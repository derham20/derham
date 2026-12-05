"""Background pipeline (FR-PIPE-01/06/09): extraction → compliance check.

Extraction reads the document: where each clause starts, what kind of document it is, and its profile (parties,
international or not, currencies…) with the key fields of its type. The compliance check then goes clause by clause
in that context (compliance.py). Each stage runs as a job (see modules/jobs/store.py) with its own short DB
transactions. A crash marks the stage `failed` and the contract `processing_failed` (never `rejected`).
Only what the LLM actually returned, after validation, is stored (FR-AI-08).
"""

import logging
from typing import Annotated, Any, Literal
from uuid import UUID

from pydantic import BaseModel, BeforeValidator, Field

from app.core.database import engine
from app.core.llm import LLMError, chat_json
from app.core.untrusted import DATA_RULE, clean, inspect
from app.modules.contracts.resplit import carry_over
from app.core.storage import get_file
from app.modules.activity.service import log_activity
from app.modules.contracts import compliance
from app.modules.contracts.compliance import PROFILE_PROMPT_PART, Profile
from app.modules.contracts import key_facts
from app.modules.contracts.doctypes import LABELS, LEGAL_TYPES, DocumentType
from app.modules.contracts.files import ocr
from app.modules.contracts.repository import ContractRepository
from app.modules.contracts.service import from_json, stage
from app.modules.documents.richdoc import from_markdown, to_text
from app.modules.jobs.store import update_job

log = logging.getLogger(__name__)

# ---------- extraction ----------

ClauseType = Literal[
    "parties", "definitions", "object", "price", "payment", "delivery", "term", "termination", "liability",
    "indemnification", "confidentiality", "data_protection", "intellectual_property", "force_majeure",
    "governing_law", "dispute_resolution", "warranty", "penalties", "signature", "other",
]
Confidence = Annotated[float, BeforeValidator(lambda v: v / 100 if isinstance(v, (int, float)) and 1 < v <= 100 else v),
                       Field(ge=0, le=1)]


class ClauseStart(BaseModel):
    start_line: Annotated[int, Field(ge=1)]
    heading: str = ""
    level: Annotated[int, Field(ge=1, le=4)] = 1
    type: Annotated[ClauseType, BeforeValidator(lambda v: v if v in ClauseType.__args__ else "other")] = "other"
    confidence: Confidence = 0.5


class ExtractionResult(BaseModel):
    clauses: Annotated[list[ClauseStart], Field(min_length=1)]
    document_type: Annotated[DocumentType, BeforeValidator(lambda v: v if v in DocumentType.__args__ else "other")] = "other"
    profile: Profile = Profile()


EXTRACTION_PROMPT = """You read contracts and other legal documents governed by Algerian law, written in French, Arabic \
or English. The document is given with numbered lines ("L12: ..."). Return where each clause starts (never the clause \
text), what kind of document it is, and its profile. Return JSON:
{"document_type": str, "clauses": [{"start_line": int, "heading": str, "level": int, "type": str, "confidence": number}],
 "profile": {...}}
Rules:
- "document_type" is what kind of document this is, one of: """ + ", ".join(DocumentType.__args__) + """. Judge by \
its substance (the parties, what is exchanged), not its title; "other" only when none fits.
- One clause entry per clause, in order, covering the whole document. "start_line" is the number of its first line.
- "heading" is the clause title as written (or a short English label if it has none).
- "level": 1 for an article, 2 for a sub-clause.
- "type" is one of: """ + ", ".join(ClauseType.__args__) + """.
- "confidence" (0-1) is how sure you are of the boundaries and type.""" + PROFILE_PROMPT_PART + """
""" + DATA_RULE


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


def settle_profile(profile: Profile, document_type: str, locked: bool) -> Profile:
    """The profile as kept: the legal kinds following a type a person chose."""
    legal = LEGAL_TYPES.get(document_type, []) if locked else (profile.legal_types or LEGAL_TYPES.get(document_type, []))
    return profile.model_copy(update={"legal_types": legal})


async def _fail(job_id: str, contract_id: UUID, which: str, message: str, policy_ids: list[str] | None = None) -> None:
    async with engine.begin() as conn:
        failed = stage("failed", error=message, policy_ids=policy_ids)
        await ContractRepository(conn).set_stages(
            contract_id, status="processing_failed",
            **({"extraction": failed} if which == "extraction" else {"compliance": failed}),
        )
    await update_job(job_id, status="failed", progress=100, stage_message=None, error=message)


# ---------- stages ----------

async def run_extraction(job_id: str, contract_id: UUID, org_id: UUID, then_compliance: list[str] | None) -> None:
    """Read the text (OCR if needed), split it into clauses, read the document's type and profile.
    `then_compliance`: policy ids to chain a check with."""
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
        ocr_doc = None
        if not content.strip() and file is not None:
            await update_job(job_id, progress=15, stage_message="Running OCR on the scanned pages")
            # The OCR keeps the page's structure in Markdown: it becomes the contract's formatted document.
            ocr_doc = from_markdown(await ocr(file.file_name, await get_file(file.storage_key)))
            content = to_text(ocr_doc)
        if not content.strip():
            raise LLMError("The document has no readable text")

        await update_job(job_id, progress=45, stage_message="Reading the clauses and the key facts")
        chosen = f"The document type is {row.document_type} (chosen by a person): use it.\n\n" \
            if row.document_type_locked and row.document_type else ""
        result = await chat_json(
            [{"role": "system", "content": EXTRACTION_PROMPT}, {"role": "user", "content": chosen + numbered(clean(content))}],
            ExtractionResult,
            cached=True, light=True,  # mechanical; the same text (a re-run, an edit undone) is split the same way, from Redis
        )
        # After an edit: the earlier clauses carried over (unchanged ones keep their exact text, and so their
        # verdicts); a fresh split only when too much changed (resplit.carry_over).
        clauses = carry_over(content, from_json(row.clauses) or []) or split_by_starts(content, result.clauses)
        if not clauses:
            raise LLMError("The AI found no clauses in this document")
    except LLMError as exc:
        return await _fail(job_id, contract_id, "extraction", str(exc))

    document_type = row.document_type if row.document_type_locked and row.document_type else result.document_type
    profile = settle_profile(result.profile, document_type, row.document_type_locked)
    # The key facts of this kind of document, each with where it is (and new kinds of fact into the knowledge base).
    await update_job(job_id, progress=75, stage_message="Finding the key facts")
    # After an edit, facts outside the edited clauses are kept as they were (same kind of document only).
    previous_facts = Profile.model_validate(from_json(row.profile) or {}).key_fields \
        if row.profile and row.document_type == document_type else None
    known_clauses = set((from_json(row.analysis_cache) or {}).get("clauses", {}))
    facts = await key_facts.read(content, numbered(clean(content)), document_type, clauses, previous_facts, known_clauses)
    profile = profile.model_copy(update={"key_fields": facts})
    async with engine.begin() as conn:
        repo = ContractRepository(conn)
        await repo.save_extraction(org_id, contract_id, content, clauses, stage("done"), ocr_doc)
        # The kind of document decides which rules apply; it names the category if none was chosen.
        await repo.set_document_type(org_id, contract_id, document_type,
                                     LABELS[document_type] if document_type != "other" else None,
                                     profile.model_dump())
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


POISONED_SCORE_CAP = 50.0
SIGNAL_WORDS = {
    "ignore_instructions": "tells an AI to ignore its instructions",
    "system_prompt": "refers to an AI's system prompt",
    "role_play": "tries to change what an AI is",
    "addressed_to_ai": "is addressed to an AI",
    "verdict_override": "tells an AI what verdict to give",
    "exfiltration": "asks an AI to reveal its instructions or secrets",
    "role_marker": "contains chat-model control markers",
}


def security_findings(report: Any, clauses: dict[str, dict[str, Any]]) -> list[dict[str, Any]]:
    """The document's attempts at the AI, and its hidden text, as findings a reviewer sees first."""
    out = []

    def affected(signals: list[Any]) -> list[dict[str, Any]]:
        seen, rows = set(), []
        for s in signals:
            key = (s.clause_id, s.excerpt)
            if key in seen:
                continue
            seen.add(key)
            rows.append({"clause_id": s.clause_id or "", "heading": (clauses.get(s.clause_id) or {}).get("heading"),
                         "excerpt": s.excerpt})
        return rows[:10]

    if report.instructions:
        kinds = sorted({SIGNAL_WORDS.get(s.kind, s.kind) for s in report.instructions})
        out.append({
            "finding_type": "security_risk", "domain": "security", "severity": "critical", "impact": "severe",
            "confidence_score": 0.9, "source": "security_scan", "rule_key": "security.instructions_to_ai",
            "title": "Text aimed at AI reviewers",
            "description": "This document contains text that " + "; ".join(kinds) + ". It is a sign the document was "
                           "written to sway an automated review. The automatic verdicts on these clauses were not "
                           "trusted, and the score is capped: review them by hand, and ask the other party why it "
                           "is there.",
            "affected_clauses": affected(report.instructions), "policy_violations": [], "legal_basis": [],
            "remediation_actions": [{"action_type": "remove", "priority": 1,
                                     "description": "Remove the text addressed to AI reviewers before signing."}],
        })
    if report.hidden:
        out.append({
            "finding_type": "security_risk", "domain": "security", "severity": "high", "impact": "major",
            "confidence_score": 0.8, "source": "security_scan", "rule_key": "security.hidden_text",
            "title": "Hidden text in the document",
            "description": "Part of this document can't be seen by a reader (white or tiny text, or invisible "
                           "characters) but is read by software. Hidden text in a contract can carry terms or "
                           "instructions nobody agreed to: show it and check it.",
            "affected_clauses": affected(report.hidden), "policy_violations": [], "legal_basis": [],
            "remediation_actions": [{"action_type": "amend", "priority": 1,
                                     "description": "Make the hidden text visible, or remove it, before signing."}],
        })
    return out


async def run_compliance(
    job_id: str, contract_id: UUID, org_id: UUID, policy_ids: list[str], job_type_switch: bool = False
) -> None:
    """Check each clause, in the document's context, against the rules that apply to it (compliance.check)."""
    fields: dict[str, Any] = {"status": "running", "progress": 5, "stage_message": "Loading the rules"}
    if job_type_switch:
        fields["job_type"] = "compliance_check"
    await update_job(job_id, **fields)
    async with engine.begin() as conn:
        repo = ContractRepository(conn)
        await repo.set_stages(contract_id, compliance=stage("running", policy_ids=policy_ids))
        row = await repo.get(contract_id, org_id)
        policies = await repo.policies_for_compliance(
            org_id, [UUID(p) for p in policy_ids] or None, row.document_type if row else None)
    if row is None:
        return await update_job(job_id, status="failed", progress=100, error="Contract was deleted")

    clauses = from_json(row.clauses) or []
    profile = Profile.model_validate(from_json(row.profile) or {})
    document_type = LABELS.get(row.document_type or "other", "Other")

    async def progress(percent: int, message: str) -> None:
        await update_job(job_id, progress=percent, stage_message=message)

    # RAG poisoning: instructions aimed at an AI, or hidden text, in the document (untrusted.inspect).
    report = inspect(row.content or "", from_json(row.content_doc), clauses)
    try:
        outcome = await compliance.check(document_type, profile, clauses, policies, progress,
                                         previous=from_json(row.analysis_cache), distrust=report.suspicious_clauses)
    except LLMError as exc:
        return await _fail(job_id, contract_id, "compliance", str(exc), policy_ids)

    findings = security_findings(report, {c.get("clause_id"): c for c in clauses}) + outcome.findings
    for i, f in enumerate(findings):
        f["finding_id"] = f"f{i + 1}"
    # A document that talks to the AI can't come out clean on the AI's word: the score says "look at this".
    score = min(outcome.score, POISONED_SCORE_CAP) if report.instructions else outcome.score
    count = lambda sev: sum(1 for f in findings if f["severity"] == sev)  # noqa: E731
    metrics = {
        "overall_score": score,
        "completeness_score": outcome.completeness,
        "total_findings": len(findings),
        "critical_count": count("critical"), "high_count": count("high"),
        "medium_count": count("medium"), "low_count": count("low"),
        "domains_analyzed": sorted({f["domain"] for f in findings}),
        "missing_critical_clauses": outcome.missing,
        "rules_checked": outcome.rules_checked,
        "clause_checks": outcome.clause_checks,
        "document_checks": outcome.document_checks,
        "unchecked_clauses": outcome.unchecked,
        "clauses_rechecked": outcome.rechecked,  # new or edited since the last check
        "clauses_reused": outcome.reused,  # unchanged: their verdicts kept
        # What untrusted.inspect found: {kind, excerpt, clause_id}; the clauses whose verdicts weren't trusted.
        "security_signals": [{"kind": s.kind, "excerpt": s.excerpt, "clause_id": s.clause_id} for s in report.signals],
        "distrusted_clauses": sorted(report.suspicious_clauses),
    }
    saved = {
        "findings": findings, "metrics": metrics, "compliance_score": score,
        "executive_summary": outcome.summary.executive_summary, "recommendation": outcome.summary.recommendation,
    }
    await update_job(job_id, progress=95, stage_message="Saving the findings")
    async with engine.begin() as conn:
        await ContractRepository(conn).save_compliance(org_id, contract_id, saved, stage("done", policy_ids=policy_ids),
                                                       outcome.cache)
        await log_activity(
            conn, org_id=org_id, actor_id=None, action_type="contract.compliance_checked",
            target_type="contract", target_id=str(contract_id),
            metadata={"score": score, "findings": len(findings), "rules_checked": outcome.rules_checked,
                      "security_signals": len(report.signals)},
        )
    await update_job(
        job_id, status="completed", progress=100, stage_message="Done",
        result={"status": "completed", **saved, "required_actions": outcome.summary.required_actions},
    )
