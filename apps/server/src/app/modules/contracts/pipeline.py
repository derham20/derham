"""Background pipeline (FR-PIPE-01/06/09): extraction → compliance check.

Each stage runs as a job (see modules/jobs/store.py) with its own short DB transactions.
A crash marks the stage `failed` and the contract `processing_failed` (never `rejected`).
Only what the LLM actually returned, after validation, is stored (FR-AI-08).
"""

import json
import logging
from typing import Annotated, Any, Literal
from uuid import UUID

from pydantic import BaseModel, Field, ValidationError

from app.core.database import engine
from app.core.llm import LLMError, chat_json
from app.core.storage import get_file
from app.modules.activity.service import log_activity
from app.modules.contracts.files import ocr
from app.modules.contracts.repository import ContractRepository
from app.modules.contracts.service import from_json, stage
from app.modules.jobs.store import update_job

log = logging.getLogger(__name__)

# ---------- LLM output schemas ----------

ClauseType = Literal[
    "parties", "definitions", "object", "price", "payment", "delivery", "term", "termination", "liability",
    "indemnification", "confidentiality", "data_protection", "intellectual_property", "force_majeure",
    "governing_law", "dispute_resolution", "warranty", "penalties", "signature", "other",
]
FindingType = Literal["policy_violation", "missing_clause", "weak_provision", "legal_risk", "financial_risk", "red_flag"]
Domain = Literal[
    "policy_compliance", "financial", "legal", "data_privacy", "payment_terms",
    "dispute_resolution", "indemnification", "confidentiality",
]
Severity = Literal["critical", "high", "medium", "low", "info"]
Impact = Literal["severe", "significant", "moderate", "minimal"]
Score = Annotated[float, Field(ge=0, le=100)]
Confidence = Annotated[float, Field(ge=0, le=1)]


class ClauseStart(BaseModel):
    start_line: Annotated[int, Field(ge=1)]
    heading: str = ""
    level: Annotated[int, Field(ge=1, le=4)] = 1
    type: ClauseType = "other"
    confidence: Confidence = 0.5


class ExtractionResult(BaseModel):
    clauses: Annotated[list[ClauseStart], Field(min_length=1)]


def numbered(content: str) -> str:
    return "\n".join(f"L{i}: {line}" for i, line in enumerate(content.splitlines(), start=1))


def split_by_starts(content: str, starts: list[ClauseStart]) -> list[dict[str, Any]]:
    """Cut the original text at the model's clause starts, so clause text is always verbatim."""
    lines = content.splitlines()
    valid = {s.start_line: s for s in starts if s.start_line <= len(lines)}  # dedupe, drop out-of-range
    ordered = [valid[k] for k in sorted(valid)]
    if ordered and ordered[0].start_line > 1 and "\n".join(lines[: ordered[0].start_line - 1]).strip():
        ordered.insert(0, ClauseStart(start_line=1, heading="Preamble", type="other", confidence=1))
    clauses = []
    for i, start in enumerate(ordered):
        end = ordered[i + 1].start_line - 1 if i + 1 < len(ordered) else len(lines)
        text = "\n".join(lines[start.start_line - 1 : end]).strip()
        if text:
            clauses.append({
                "clause_id": f"c{len(clauses) + 1}", "heading": start.heading, "text": text,
                "level": start.level, "type": start.type, "confidence": start.confidence,
            })
    return clauses


class AffectedClause(BaseModel):
    clause_id: str
    heading: str | None = None
    excerpt: str | None = None


class PolicyReference(BaseModel):
    policy_name: str
    requirement: str
    section: str | None = None


class RemediationAction(BaseModel):
    action_type: str
    description: str
    priority: Annotated[int, Field(ge=1, le=5)] = 3


class Finding(BaseModel):
    finding_type: FindingType
    domain: Domain
    severity: Severity
    impact: Impact
    confidence_score: Confidence
    title: str
    description: str
    affected_clauses: list[AffectedClause] = []
    policy_violations: list[PolicyReference] = []
    remediation_actions: list[RemediationAction] = []
    business_consequence: str | None = None


class ComplianceResult(BaseModel):
    # Validated one by one below, so a single malformed finding doesn't sink the whole check.
    findings: list[dict[str, Any]]
    overall_score: Score
    completeness_score: Score
    domains_analyzed: list[str] = []
    missing_critical_clauses: list[str] = []
    executive_summary: str
    recommendation: str
    required_actions: list[str] = []


EXTRACTION_PROMPT = """You split contracts into clauses. Contracts are governed by Algerian law and may be written in \
French, Arabic or English. The contract is given with numbered lines ("L12: ..."). Return only where each clause \
starts, never the clause text. Return JSON:
{"clauses": [{"start_line": int, "heading": str, "level": int, "type": str, "confidence": number}]}
Rules:
- One entry per clause, in order, covering the whole contract. "start_line" is the number of the clause's first line.
- "heading" is the clause title as written (or a short English label if it has none).
- "level": 1 for an article, 2 for a sub-clause.
- "type" is one of: """ + ", ".join(ClauseType.__args__) + """.
- "confidence" (0-1) is how sure you are of the boundaries and type."""

COMPLIANCE_PROMPT = """You are a compliance analyst for Algerian organisations. Check the contract clauses against \
the organisation's policies and Algerian law (amounts are expected in DZD; flag other currencies). \
Write everything in English. Return JSON:
{"findings": [{"finding_type": str, "domain": str, "severity": str, "impact": str, "confidence_score": number,
  "title": str, "description": str,
  "affected_clauses": [{"clause_id": str, "heading": str, "excerpt": str}],
  "policy_violations": [{"policy_name": str, "requirement": str, "section": str}],
  "remediation_actions": [{"action_type": str, "description": str, "priority": int}],
  "business_consequence": str}],
 "overall_score": number, "completeness_score": number, "domains_analyzed": [str],
 "missing_critical_clauses": [str], "executive_summary": str, "recommendation": str, "required_actions": [str]}
Allowed values:
- finding_type: """ + ", ".join(FindingType.__args__) + """
- domain: """ + ", ".join(Domain.__args__) + """
- severity: """ + ", ".join(Severity.__args__) + """
- impact: """ + ", ".join(Impact.__args__) + """
Rules:
- Only cite clause_id values that appear in the contract clauses. Only cite policies that appear in the policies list.
- policy_violations is empty when a finding isn't about a listed policy.
- Scores are 0-100 (100 = fully compliant / complete). priority is 1 (urgent) to 5.
- Findings support a human decision; they are not legal advice. Don't invent facts that aren't in the text.
- Report at most 8 findings, most important first. Keep it short (output length is what makes this slow): \
description and business_consequence one sentence each, at most 2 remediation_actions per finding, \
executive_summary at most 3 sentences, required_actions at most 5."""


# ---------- helpers ----------

async def _fail(job_id: str, contract_id: UUID, which: str, message: str, policy_ids: list[str] | None = None) -> None:
    async with engine.begin() as conn:
        failed = stage("failed", error=message, policy_ids=policy_ids)
        await ContractRepository(conn).set_stages(
            contract_id, status="processing_failed",
            **({"extraction": failed} if which == "extraction" else {"compliance": failed}),
        )
    await update_job(job_id, status="failed", progress=100, stage_message=None, error=message)


def _clean_findings(raw: list[dict[str, Any]], clause_ids: set[str], policy_names: set[str]) -> list[dict[str, Any]]:
    findings = []
    for item in raw:
        try:
            f = Finding.model_validate(item)
        except ValidationError:
            log.warning("dropping malformed finding: %s", str(item)[:200])
            continue
        # Never show a link the model made up.
        f.affected_clauses = [c for c in f.affected_clauses if c.clause_id in clause_ids]
        f.policy_violations = [p for p in f.policy_violations if p.policy_name in policy_names]
        findings.append({"finding_id": f"f{len(findings) + 1}", **f.model_dump(), "source": "compliance_agent"})
    return findings


def _metrics(result: ComplianceResult, findings: list[dict[str, Any]]) -> dict[str, Any]:
    count = lambda sev: sum(1 for f in findings if f["severity"] == sev)  # noqa: E731
    return {
        "overall_score": round(result.overall_score, 1),
        "completeness_score": round(result.completeness_score, 1),
        "total_findings": len(findings),  # counted here, not trusted from the model
        "critical_count": count("critical"),
        "high_count": count("high"),
        "medium_count": count("medium"),
        "low_count": count("low"),
        "domains_analyzed": [d for d in result.domains_analyzed if d in Domain.__args__],
        "missing_critical_clauses": result.missing_critical_clauses,
    }


# ---------- stages ----------

async def run_extraction(job_id: str, contract_id: UUID, org_id: UUID, then_compliance: list[str] | None) -> None:
    """Read the text (OCR if needed), split it into clauses. `then_compliance`: policy ids to chain a check with."""
    await update_job(job_id, status="running", progress=5, stage_message="Reading the document")
    async with engine.begin() as conn:
        repo = ContractRepository(conn)
        await repo.set_stages(contract_id, extraction=stage("running"))
        row = await repo.get(contract_id, org_id)
        file = await repo.get_file(contract_id) if row and not row.content.strip() else None
    file = file if file and file.needs_ocr else None
    if row is None:
        return await update_job(job_id, status="failed", progress=100, error="Contract was deleted")

    try:
        content = row.content
        if not content.strip() and file is not None:
            await update_job(job_id, progress=15, stage_message="Running OCR on the scanned pages")
            content = await ocr(file.file_name, await get_file(file.storage_key))
        if not content.strip():
            raise LLMError("The document has no readable text")

        await update_job(job_id, progress=45, stage_message="Splitting the contract into clauses")
        result = await chat_json(
            [{"role": "system", "content": EXTRACTION_PROMPT}, {"role": "user", "content": numbered(content)}],
            ExtractionResult,
        )
        clauses = split_by_starts(content, result.clauses)
        if not clauses:
            raise LLMError("The AI found no clauses in this document")
    except LLMError as exc:
        return await _fail(job_id, contract_id, "extraction", str(exc))

    async with engine.begin() as conn:
        repo = ContractRepository(conn)
        await repo.save_extraction(contract_id, content, clauses, stage("done"))
        # Fresh clauses make any previous compliance result out of date.
        if not then_compliance and from_json(row.compliance)["status"] == "done":
            await repo.set_stages(contract_id, compliance=stage("stale"))
        await log_activity(
            conn, org_id=org_id, actor_id=None, action_type="contract.extracted",
            target_type="contract", target_id=str(contract_id), metadata={"clauses": len(clauses)},
        )

    if then_compliance is not None:
        await update_job(job_id, progress=100, stage_message="Clauses extracted")
        return await run_compliance(job_id, contract_id, org_id, then_compliance, job_type_switch=True)
    await update_job(job_id, status="completed", progress=100, stage_message="Done", result={"clauses": clauses})


async def run_compliance(
    job_id: str, contract_id: UUID, org_id: UUID, policy_ids: list[str], job_type_switch: bool = False
) -> None:
    fields: dict[str, Any] = {"status": "running", "progress": 5, "stage_message": "Loading policies"}
    if job_type_switch:
        fields["job_type"] = "compliance_check"
    await update_job(job_id, **fields)
    async with engine.begin() as conn:
        repo = ContractRepository(conn)
        await repo.set_stages(contract_id, compliance=stage("running", policy_ids=policy_ids))
        row = await repo.get(contract_id, org_id)
        policies = await repo.policies_for_compliance(org_id, [UUID(p) for p in policy_ids] or None)
    if row is None:
        return await update_job(job_id, status="failed", progress=100, error="Contract was deleted")

    clauses = from_json(row.clauses) or []
    policy_payload = [
        {"name": p.name, "type": p.policy_type, "country": p.country, "clauses": from_json(p.clauses)} for p in policies
    ]
    await update_job(job_id, progress=30, stage_message=f"Checking against {len(policies)} policies")
    try:
        result = await chat_json(
            [
                {"role": "system", "content": COMPLIANCE_PROMPT},
                {"role": "user", "content": json.dumps(
                    {"policies": policy_payload,
                     "contract_clauses": [{k: c.get(k) for k in ("clause_id", "heading", "text")} for c in clauses]},
                    ensure_ascii=False,
                )},
            ],
            ComplianceResult,
        )
    except LLMError as exc:
        return await _fail(job_id, contract_id, "compliance", str(exc), policy_ids)

    await update_job(job_id, progress=85, stage_message="Saving findings")
    findings = _clean_findings(result.findings, {c["clause_id"] for c in clauses}, {p.name for p in policies})
    metrics = _metrics(result, findings)
    saved = {
        "findings": findings, "metrics": metrics, "compliance_score": metrics["overall_score"],
        "executive_summary": result.executive_summary, "recommendation": result.recommendation,
    }
    async with engine.begin() as conn:
        await ContractRepository(conn).save_compliance(contract_id, saved, stage("done", policy_ids=policy_ids))
        await log_activity(
            conn, org_id=org_id, actor_id=None, action_type="contract.compliance_checked",
            target_type="contract", target_id=str(contract_id),
            metadata={"score": metrics["overall_score"], "findings": len(findings)},
        )
    await update_job(
        job_id, status="completed", progress=100, stage_message="Done",
        result={"status": "completed", **saved, "required_actions": result.required_actions},
    )

