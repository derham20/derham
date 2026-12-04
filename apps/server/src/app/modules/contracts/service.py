import asyncio
import difflib
import hashlib
import json
from datetime import UTC, datetime
from pathlib import Path
from typing import Any
from uuid import UUID, uuid4

from app.api.dependencies import OrgUser
from app.core.errors import AppError
from app.generated.db import models
from app.core.llm import LLMError, chat_json
from app.core.storage import delete_file, get_file, put_file
from app.generated.db.contracts import (
    CreateContractParams,
    InsertContractFileParams,
    InsertContractVersionParams,
    ListContractsParams,
    UpdateContractClausesParams,
    UpdateContractFieldsParams,
    UpdateContractStatusParams,
)
from app.modules.activity.service import log_activity
from app.modules.jobs.store import active_job_for, create_job, spawn
from app.modules.notifications.service import Note, members_except, notify
from app.modules.contracts.repository import ContractRepository
from app.modules.contracts.schemas import (
    ActiveJob,
    ClauseUpdateIn,
    ContractOut,
    ContractUpdateIn,
    DashboardStatsOut,
    DiffSummary,
    RegenerationOut,
    StageState,
    StatusUpdateIn,
    TreatmentStatusOut,
    VersionOut,
)


def from_json(value: Any) -> Any:
    """JSONB comes back as text through SQLAlchemy's text() queries."""
    return json.loads(value) if isinstance(value, str) else value


def stage(status: str, error: str | None = None, policy_ids: list[str] | None = None) -> dict[str, Any]:
    state: dict[str, Any] = {"status": status, "error": error, "updated_at": datetime.now(UTC).isoformat()}
    if policy_ids is not None:
        state["policy_ids"] = policy_ids
    return state


def to_out(row: models.Contract, active_job: ActiveJob | None = None) -> ContractOut:
    findings = from_json(row.findings) or []
    return ContractOut(
        id=str(row.id),
        file_name=row.file_name,
        file_id=str(row.id),
        created_by=str(row.created_by) if row.created_by else None,
        category=row.category,
        content=row.content,
        status=row.status,  # type: ignore[arg-type]
        version=row.version,
        created_at=row.created_at,
        uploaded_at=row.uploaded_at,
        last_updated=row.last_updated,
        clauses=from_json(row.clauses) or [],
        findings=findings,
        risks=findings,
        metrics=from_json(row.metrics),
        compliance_score=row.compliance_score,
        executive_summary=row.executive_summary,
        recommendation=row.recommendation,
        extraction=StageState(**from_json(row.extraction)),
        compliance=StageState(**from_json(row.compliance)),
        signature=from_json(row.signature),
        active_job=active_job,
    )


def content_hash(content: str) -> str:
    return hashlib.sha256(content.encode()).hexdigest()


def line_diff(old: str, new: str) -> tuple[int, int]:
    added = removed = 0
    for line in difflib.unified_diff(old.splitlines(), new.splitlines(), lineterm="", n=0):
        if line.startswith("+") and not line.startswith("+++"):
            added += 1
        elif line.startswith("-") and not line.startswith("---"):
            removed += 1
    return added, removed


# FR-WF-01. processing_failed is only set (and cleared) by the pipeline.
TRANSITIONS = {
    "draft": {"under_review"},
    "under_review": {"approved", "rejected"},
    "rejected": {"under_review"},
    "approved": {"signed"},
}
OWNER_ONLY = {"approved", "rejected"}
# How a decision reads in the uploader's notification: "Amina approved Contract.pdf."
DECISION_WORDS = {"approved": "approved", "rejected": "rejected", "signed": "signed"}

REGENERATE_PROMPT = """You redraft one clause of a contract governed by Algerian law so it resolves the listed compliance findings. Keep the clause's original language (French, Arabic or English), legal register and intent; change only what the findings require. Return JSON:
{"text": str, "rationale": str, "addressed_finding_ids": [str]}
"text" is the full new clause text. "rationale" explains the changes in English, in 1-3 sentences. "addressed_finding_ids" only lists ids from the findings given."""


class ContractService:
    def __init__(self, repo: ContractRepository):
        self.repo = repo

    async def get_row(self, user: OrgUser, contract_id: UUID) -> models.Contract:
        row = await self.repo.get(contract_id, user.org_id)
        if row is None:
            raise AppError(404, "Contract not found")
        return row

    async def list_contracts(self, user: OrgUser, status: str | None, sort: str, skip: int, limit: int) -> list[models.Contract]:
        return await self.repo.list_contracts(ListContractsParams(org_id=user.org_id, status=status, sort=sort, off=skip, lim=limit))

    async def stats(self, user: OrgUser) -> DashboardStatsOut:
        s = await self.repo.stats(user.org_id, user.id)
        assert s is not None
        return DashboardStatsOut(
            totalContracts=s.total, pendingContracts=s.pending, completedContracts=s.completed,
            discardedContracts=s.discarded, untreatedContracts=s.untreated, myContracts=s.mine,
        )

    async def create(self, user: OrgUser, file_name: str, category: str | None, content: str, source: str) -> models.Contract:
        row = await self.repo.create(
            CreateContractParams(
                org_id=user.org_id, created_by=user.id, file_name=file_name, category=category, content=content,
                extraction=json.dumps(stage("pending")), compliance=json.dumps(stage("pending")),
            )
        )
        assert row is not None
        await self.repo.add_version(
            InsertContractVersionParams(
                contract_id=row.id, version=1, content_hash=content_hash(content), author_id=user.id,
                co_author_ids=[], lines_added=len(content.splitlines()), lines_removed=0, changed_fields=["content"],
            )
        )
        await log_activity(
            self.repo.conn, org_id=user.org_id, actor_id=user.id, action_type=f"contract.{source}",
            target_type="contract", target_id=str(row.id), metadata={"file_name": file_name},
        )
        return row

    async def delete(self, user: OrgUser, contract_id: UUID) -> None:
        row = await self.get_row(user, contract_id)
        file = await self.repo.get_file(contract_id)
        await self.repo.delete(contract_id, user.org_id)
        if file:
            await delete_file(file.storage_key)
        await log_activity(
            self.repo.conn, org_id=user.org_id, actor_id=user.id, action_type="contract.deleted",
            target_type="contract", target_id=str(contract_id), metadata={"file_name": row.file_name},
        )

    async def out(self, row: models.Contract) -> ContractOut:
        job = await active_job_for(row.id)
        return to_out(row, ActiveJob.model_validate(job) if job else None)

    async def upload(self, user: OrgUser, file_name: str, content_type: str, data: bytes,
                     name: str | None, category: str | None) -> models.Contract:
        from app.modules.contracts.files import quick_text  # heavy imports (pdf, docx, images)

        text = await asyncio.to_thread(quick_text, file_name, data)
        row = await self.create(user, name or file_name, category, text or "", "uploaded")
        # Every original goes to object storage. If that fails the request fails and the
        # transaction rolls back, so there's never a contract without its file.
        key = f"{user.org_id}/{row.id}/{uuid4().hex}{Path(file_name).suffix.lower()}"
        await put_file(key, data, content_type)
        await self.repo.add_file(InsertContractFileParams(
            contract_id=row.id, file_name=file_name, content_type=content_type, storage_key=key,
            size_bytes=len(data), needs_ocr=text is None,  # scan or photo: the extraction job runs OCR
        ))
        return row

    async def start_job(self, user: OrgUser, contract_id: UUID, kind: str,
                        policy_ids: list[str] | None = None, chain_compliance: bool = False) -> str:
        from app.modules.contracts.pipeline import run_compliance, run_extraction  # avoids an import cycle

        row = await self.get_row(user, contract_id)
        if kind == "compliance_check" and from_json(row.extraction)["status"] != "done":
            raise AppError(409, "Extract the clauses before running the compliance check")
        job_id = await create_job(user.org_id, kind, contract_id, user_id=user.id)
        if job_id is None:
            raise AppError(409, "This contract is already being processed")
        if row.status == "processing_failed":
            await self.repo.set_stages(contract_id, status="draft")
        org_id = user.org_id
        if kind == "extract_clauses":
            chain = (policy_ids or []) if chain_compliance else None
            spawn(job_id, lambda: run_extraction(job_id, contract_id, org_id, chain))
        else:
            spawn(job_id, lambda: run_compliance(job_id, contract_id, org_id, policy_ids or []))
        return job_id

    async def retry(self, user: OrgUser, contract_id: UUID) -> str:
        """FR-PIPE-09: restart the stage that isn't done."""
        row = await self.get_row(user, contract_id)
        if from_json(row.extraction)["status"] != "done":
            return await self.start_job(user, contract_id, "extract_clauses")
        policy_ids = from_json(row.compliance).get("policy_ids") or []
        return await self.start_job(user, contract_id, "compliance_check", policy_ids)

    # ---------- contract detail (#8) ----------

    async def _conflict(self, user: OrgUser, contract_id: UUID) -> None:
        """The versioned update matched nothing: 404 if gone, else 409 with the current state (FR-CON-03)."""
        row = await self.get_row(user, contract_id)
        raise AppError(
            409, "This contract was changed by someone else. Review the latest version before saving.",
            {"current_version": row.version, "current_content": row.content,
             "current_name": row.file_name, "current_category": row.category},
        )

    async def _ensure_idle(self, contract_id: UUID) -> None:
        if await active_job_for(contract_id):
            raise AppError(409, "This contract is being processed. Wait for it to finish, then save again.")

    async def _record_version(self, user: OrgUser, old: models.Contract, new: models.Contract, fields: list[str],
                              co_author_ids: list[UUID] | None = None) -> tuple[int, int]:
        added, removed = line_diff(old.content, new.content)
        await self.repo.add_version(
            InsertContractVersionParams(
                contract_id=new.id, version=new.version, content_hash=content_hash(new.content), author_id=user.id,
                co_author_ids=co_author_ids or [], lines_added=added, lines_removed=removed, changed_fields=fields,
            )
        )
        return added, removed

    async def _log(self, user: OrgUser, action: str, contract_id: UUID, metadata: dict[str, Any]) -> None:
        await log_activity(
            self.repo.conn, org_id=user.org_id, actor_id=user.id, action_type=action,
            target_type="contract", target_id=str(contract_id), metadata=metadata,
        )

    async def treatment_status(self, user: OrgUser, contract_id: UUID) -> TreatmentStatusOut:
        row = await self.get_row(user, contract_id)
        ext, comp = StageState(**from_json(row.extraction)), StageState(**from_json(row.compliance))
        if ext.status != "done":
            next_action = "retry_extraction" if ext.status == "failed" else "extract_clauses"
        elif comp.status == "failed":
            next_action = "retry_compliance"
        elif comp.status != "done":
            next_action = "compliance_check"
        else:
            next_action = None
        job = await active_job_for(row.id)
        return TreatmentStatusOut(
            extraction=ext, compliance=comp, treated=ext.status == "done" and comp.status == "done",
            next_action=next_action, active_job=ActiveJob.model_validate(job) if job else None,
        )

    async def update(self, user: OrgUser, contract_id: UUID, data: ContractUpdateIn) -> models.Contract:
        """Saves with a version check. New text re-runs extraction then compliance (same policies as before)."""
        old = await self.get_row(user, contract_id)
        await self._ensure_idle(contract_id)
        content_changed = data.content is not None and data.content != old.content
        pending = json.dumps(stage("pending")) if content_changed else None
        row = await self.repo.update_fields(
            UpdateContractFieldsParams(
                content=data.content if content_changed else None, file_name=data.name, category=data.category,
                extraction=pending, compliance=pending,
                id=contract_id, org_id=user.org_id, expected_version=data.expected_version,
            )
        )
        if row is None:
            await self._conflict(user, contract_id)
        assert row is not None
        fields = [f for f, changed in (
            ("content", content_changed),
            ("file_name", data.name is not None and data.name != old.file_name),
            ("category", data.category is not None and data.category != old.category),
        ) if changed]
        await self._record_version(user, old, row, fields)
        await self._log(user, "contract.updated", contract_id, {"version": row.version, "fields": fields})
        if content_changed:
            policy_ids = from_json(old.compliance).get("policy_ids") or []
            await self.start_job(user, contract_id, "extract_clauses", policy_ids, chain_compliance=True)
            from app.modules.collab.rooms import rooms  # avoids an import cycle

            await rooms.text_saved(contract_id, row.content, row.version)  # people editing live see this save
        return row

    async def save_live_change(self, author: OrgUser, contract_id: UUID, content: str,
                               co_author_ids: list[UUID], sections: list[str]) -> tuple[models.Contract, bool] | None:
        """Saves one live co-editing change (FR-COL-02): a version and a `contract.edited` entry for its author, with
        those who edited the same section as co-authors. Unlike update() it is never refused: the live document is
        the latest text, so it saves on top of any save made meanwhile, and saves while an analysis runs.

        Returns the row and whether the analysis (re-run on each change) can start now: not while one is running,
        whose result is about older text, so the room starts it once that one is done. None if the contract is gone."""
        for _ in range(3):  # a REST save can land between the read and the write: write on top of it
            old = await self.repo.get(contract_id, author.org_id)
            if old is None:
                return None
            if content == old.content:
                return old, False
            busy = await active_job_for(contract_id) is not None
            pending = None if busy else json.dumps(stage("pending"))
            row = await self.repo.update_fields(
                UpdateContractFieldsParams(
                    content=content, file_name=None, category=None, extraction=pending, compliance=pending,
                    id=contract_id, org_id=author.org_id, expected_version=old.version,
                )
            )
            if row is None:
                continue
            added, removed = await self._record_version(author, old, row, ["content"], co_author_ids)
            await self._log(author, "contract.edited", contract_id, {
                "version": row.version, "lines_added": added, "lines_removed": removed, "sections": sections,
                "co_author_ids": [str(u) for u in co_author_ids],
            })
            return row, not busy
        raise AppError(409, "This contract keeps changing: the live change will be saved on the next try")

    async def start_analysis(self, user: OrgUser, contract_id: UUID) -> bool:
        """Re-runs extraction then compliance (same policies as before) after a live change. False when one is
        already running."""
        row = await self.get_row(user, contract_id)
        policy_ids = from_json(row.compliance).get("policy_ids") or []
        try:
            await self.start_job(user, contract_id, "extract_clauses", policy_ids, chain_compliance=True)
        except AppError as exc:
            if exc.status == 409:
                return False
            raise
        return True

    async def update_clause(self, user: OrgUser, contract_id: UUID, clause_id: str, data: ClauseUpdateIn) -> models.Contract:
        old = await self.get_row(user, contract_id)
        await self._ensure_idle(contract_id)
        clauses = from_json(old.clauses) or []
        clause = next((c for c in clauses if c.get("clause_id") == clause_id), None)
        if clause is None:
            raise AppError(404, "Clause not found")
        old_text = clause.get("text") or ""
        clause["text"] = data.text
        if data.heading is not None:
            clause["heading"] = data.heading
        # Keep the document text in step when the old clause text is found verbatim.
        content = old.content.replace(old_text, data.text, 1) if old_text and old_text in old.content else old.content
        compliance = from_json(old.compliance)
        if compliance["status"] != "pending":  # FR-PIPE-06: editing a clause makes the last check stale
            compliance = stage("stale", policy_ids=compliance.get("policy_ids"))
        row = await self.repo.update_clauses(
            UpdateContractClausesParams(
                clauses=json.dumps(clauses), content=content, compliance=json.dumps(compliance),
                id=contract_id, org_id=user.org_id, expected_version=data.expected_version or old.version,
            )
        )
        if row is None:
            await self._conflict(user, contract_id)
        assert row is not None
        fields = ["clauses", "content"] if content != old.content else ["clauses"]
        await self._record_version(user, old, row, fields)
        await self._log(user, "contract.clause_updated", contract_id, {"clause_id": clause_id, "version": row.version})
        return row

    async def regenerate_clause(self, user: OrgUser, contract_id: UUID, clause_id: str) -> RegenerationOut:
        """FR-AI-07: a proposal only. Nothing is saved until the user confirms with update_clause."""
        row = await self.get_row(user, contract_id)
        clause = next((c for c in from_json(row.clauses) or [] if c.get("clause_id") == clause_id), None)
        if clause is None:
            raise AppError(404, "Clause not found")
        findings = [
            f for f in from_json(row.findings) or []
            if any(a.get("clause_id") == clause_id for a in f.get("affected_clauses", []))
        ]
        payload = {
            "clause": {"heading": clause.get("heading"), "text": clause.get("text")},
            "findings": [{k: f.get(k) for k in ("finding_id", "title", "description", "severity", "remediation_actions")}
                         for f in findings],
        }
        try:
            result = await chat_json(
                [{"role": "system", "content": REGENERATE_PROMPT},
                 {"role": "user", "content": json.dumps(payload, ensure_ascii=False)}],
                RegenerationOut,
            )
        except LLMError as exc:
            raise AppError(503, f"Couldn't regenerate the clause: {exc}") from exc
        known = {f["finding_id"] for f in findings}
        result.addressed_finding_ids = [i for i in result.addressed_finding_ids if i in known]
        return result

    async def update_status(self, user: OrgUser, contract_id: UUID, data: StatusUpdateIn) -> models.Contract:
        old = await self.get_row(user, contract_id)
        if data.status not in TRANSITIONS.get(old.status, set()):
            raise AppError(409, f"A contract can't go from {old.status.replace('_', ' ')} to {data.status.replace('_', ' ')}")
        if data.status in OWNER_ONLY and user.role != "owner":
            raise AppError(403, "Only the owner can approve or reject a contract")
        signature = None
        if data.status == "signed":
            if not data.signature_image:
                raise AppError(422, "Draw a signature to sign the contract")
            signature = json.dumps({
                "image_key": data.signature_image, "signer_id": str(user.id),
                "signer_name": user.full_name, "signed_at": datetime.now(UTC).isoformat(),
            })
        row = await self.repo.update_status(
            UpdateContractStatusParams(
                status=data.status, signature=signature, id=contract_id, org_id=user.org_id,
                expected_version=data.expected_version or old.version,
            )
        )
        if row is None:
            await self._conflict(user, contract_id)
        assert row is not None
        await self._record_version(user, old, row, ["status", "signature"] if signature else ["status"])
        await self._log(user, f"contract.{data.status}", contract_id, {"from": old.status, "to": data.status})
        await self._notify_decision(user, row)
        return row

    async def _notify_decision(self, user: OrgUser, row: models.Contract) -> None:
        """FR-NOT-01 approval requests: a contract sent for review tells the owners (they decide); a decision
        tells whoever uploaded the contract. Nobody is told about their own action."""
        link = f"/contracts/{row.id}"
        if row.status == "under_review":
            owners = await members_except(self.repo.conn, user.org_id, user.id, owners_only=True)
            notes = [Note(o, "contract.review_requested", f"{user.full_name} sent {row.file_name} for your review.",
                          link, "approval_requests") for o in owners]
        elif row.status in DECISION_WORDS and row.created_by and row.created_by != user.id:
            notes = [Note(row.created_by, f"contract.{row.status}",
                          f"{user.full_name} {DECISION_WORDS[row.status]} {row.file_name}.", link, "approval_requests")]
        else:
            return
        await notify(self.repo.conn, notes)

    async def versions(self, user: OrgUser, contract_id: UUID, skip: int, limit: int) -> list[VersionOut]:
        await self.get_row(user, contract_id)
        return [
            VersionOut(
                id=str(v.id), version=v.version, content_hash=v.content_hash,
                author_id=str(v.author_id) if v.author_id else None,
                co_author_ids=[str(u) for u in v.co_author_ids],
                diff_summary=DiffSummary(
                    lines_added=v.lines_added, lines_removed=v.lines_removed, changed=bool(v.changed_fields)
                ),
                changed_fields=v.changed_fields, created_at=v.created_at,
            )
            for v in await self.repo.versions(contract_id, limit, skip)
        ]

    async def original_file(self, user: OrgUser, contract_id: UUID) -> tuple[bytes, str, str]:
        """The uploaded original as stored (#27): its bytes, content type and file name."""
        await self.get_row(user, contract_id)  # 404 unless it's in the user's organisation
        file = await self.repo.get_file(contract_id)
        if file is None:  # written in the app
            raise AppError(404, "This contract has no original file")
        return await get_file(file.storage_key), file.content_type, file.file_name

    async def export_pdf(self, user: OrgUser, contract_id: UUID) -> tuple[str, bytes]:
        from app.modules.contracts.pdf import render_pdf

        row = await self.get_row(user, contract_id)
        data = await asyncio.to_thread(render_pdf, row.file_name, row.content)
        await self._log(user, "contract.exported", contract_id, {"format": "pdf"})
        return row.file_name, data
