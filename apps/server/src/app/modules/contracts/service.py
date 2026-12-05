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
from app.modules.documents import richdoc
from app.modules.jobs.store import active_job_for, create_job, spawn
from app.modules.notifications.service import Note, members_except, notify
from app.modules.organizations.repository import OrganizationRepository
from app.modules.contracts.access import viewer_of
from app.modules.contracts.repository import ContractRepository
from app.core.untrusted import DATA_RULE, clean
from app.modules.contracts.changes import Version, compare
from app.modules.contracts.schemas import (
    ChangeAuthor,
    ChangeRow,
    ChangesOut,
    ActiveJob,
    AssigneeOut,
    ClauseUpdateIn,
    ContractOut,
    ContractUpdateIn,
    DashboardStatsOut,
    DiffSummary,
    RegenerationOut,
    StageState,
    StatusUpdateIn,
    TreatmentStatusOut,
    VersionDetailOut,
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
        document_type=row.document_type,
        document_type_locked=row.document_type_locked,
        profile=from_json(row.profile),
        content=row.content,
        content_doc=richdoc.doc_of(row.content_doc, row.content),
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
        review=from_json(row.review),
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
    "under_review": {"approved", "rejected", "changes_requested"},
    "changes_requested": {"under_review"},  # the author changed the clauses and sends it back
    "rejected": {"under_review"},
    "approved": {"signed"},
}
# FR-WF-02: the review decision, taken by an owner or a legal reviewer.
DECISIONS = {"approved", "rejected", "changes_requested"}
# Approval completes a contract: from then on its text is what was approved, and can only be signed.
COMPLETED = {"approved", "signed"}


def ensure_editable(row: models.Contract) -> None:
    """A completed contract's text can't change (its name and category can)."""
    if row.status in COMPLETED:
        raise AppError(409, "This contract is complete: it was approved, so its text can't change any more")
REVIEWER_ROLES = {"owner", "legal"}
# How a decision reads in the uploader's notification: "Amina approved Contract.pdf."
DECISION_WORDS = {"approved": "approved", "rejected": "rejected", "changes_requested": "requested changes to",
                  "signed": "signed"}

REGENERATE_PROMPT = """You redraft one clause of a contract governed by Algerian law so it resolves the listed compliance findings. Keep the clause's original language (French, Arabic or English), legal register and intent; change only what the findings require. Return JSON:
{"text": str, "rationale": str, "addressed_finding_ids": [str]}
"text" is the full new clause text. "rationale" explains the changes in English, in 1-3 sentences. "addressed_finding_ids" only lists ids from the findings given.""" + "\n" + DATA_RULE


IMAGE_EXT = {"image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp"}


def image_type(data: bytes) -> str | None:
    """A picture's type from its first bytes (never the client's word for it)."""
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if data[:6] in (b"GIF87a", b"GIF89a"):
        return "image/gif"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    return None


class ContractService:
    def __init__(self, repo: ContractRepository):
        self.repo = repo

    async def get_row(self, user: OrgUser, contract_id: UUID) -> models.Contract:
        """The contract, if this user may open it (FR-ACC-01). Every per-contract action starts here."""
        row = await self.repo.get_for(contract_id, user.org_id, viewer_of(user))
        if row is None:
            raise AppError(404, "Contract not found")
        return row

    async def list_contracts(self, user: OrgUser, status: str | None, sort: str, skip: int, limit: int) -> list[models.Contract]:
        return await self.repo.list_contracts(ListContractsParams(
            org_id=user.org_id, status=status, viewer_id=viewer_of(user), sort=sort, off=skip, lim=limit))

    async def stats(self, user: OrgUser) -> DashboardStatsOut:
        s = await self.repo.stats(user.org_id, user.id, viewer_of(user))
        assert s is not None
        return DashboardStatsOut(
            totalContracts=s.total, pendingContracts=s.pending, completedContracts=s.completed,
            discardedContracts=s.discarded, untreatedContracts=s.untreated, myContracts=s.mine,
        )

    async def create(self, user: OrgUser, file_name: str, category: str | None, content: str, source: str,
                     doc: richdoc.Node | None = None) -> models.Contract:
        """A new contract from its formatted document, or from text (Markdown) when it has none. Empty text (a scan
        waiting for OCR) stays empty."""
        if doc is None and content.strip():
            doc = richdoc.from_markdown(content)
        if doc is not None:
            content = richdoc.to_text(doc)
        row = await self.repo.create(
            CreateContractParams(
                org_id=user.org_id, created_by=user.id, file_name=file_name, category=category, content=content,
                content_doc=json.dumps(doc) if doc is not None else None,
                extraction=json.dumps(stage("pending")), compliance=json.dumps(stage("pending")),
            )
        )
        assert row is not None
        await self.repo.add_version(
            row.org_id,
            InsertContractVersionParams(
                contract_id=row.id, version=1, content_hash=content_hash(content), author_id=user.id,
                co_author_ids=[], lines_added=len(content.splitlines()), lines_removed=0, changed_fields=["content"],
                sections=[], content=content, content_doc=json.dumps(doc) if doc is not None else None,
            )
        )
        await log_activity(
            self.repo.conn, org_id=user.org_id, actor_id=user.id, action_type=f"contract.{source}",
            target_type="contract", target_id=str(row.id), metadata={"file_name": file_name},
        )
        return row

    async def delete(self, user: OrgUser, contract_id: UUID) -> None:
        row = await self.get_row(user, contract_id)
        # Being assigned a contract is to work on it, not to remove it for everyone.
        if user.role != "owner" and row.created_by != user.id:
            raise AppError(403, "Only an owner or whoever uploaded it can delete this contract")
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
        out = to_out(row, ActiveJob.model_validate(job) if job else None)
        out.assignees = (await self.assignees_of([row.id])).get(row.id, [])
        return out

    # ---------- assignments (FR-ACC-01) ----------

    async def assignees_of(self, contract_ids: list[UUID]) -> dict[UUID, list[AssigneeOut]]:
        found: dict[UUID, list[AssigneeOut]] = {}
        for a in await self.repo.assignees(contract_ids):
            found.setdefault(a.contract_id, []).append(
                AssigneeOut(id=str(a.user_id), full_name=a.full_name, email=a.email, assigned_at=a.created_at))
        return found

    async def set_assignees(self, user: OrgUser, contract_id: UUID, user_ids: list[UUID]) -> list[AssigneeOut]:
        """Owners choose who else may open a contract: the list given replaces the current one. Each newly
        assigned person is told; someone taken off just stops seeing it."""
        if user.role != "owner":
            raise AppError(403, "Only an owner can choose who works on a contract")
        row = await self.get_row(user, contract_id)
        members = {m.user_id: m for m in await OrganizationRepository(self.repo.conn).list_members(user.org_id)}
        wanted = set(dict.fromkeys(user_ids))
        if unknown := [str(u) for u in wanted if u not in members]:
            raise AppError(422, f"Not a member of your organisation: {', '.join(unknown)}")
        current = {UUID(a.id) for a in (await self.assignees_of([contract_id])).get(contract_id, [])}
        added = wanted - current
        for member_id in added:
            await self.repo.assign(contract_id, member_id, user.id)
        for member_id in current - wanted:
            await self.repo.unassign(contract_id, member_id)
        if added or current - wanted:
            await self._log(user, "contract.assigned", contract_id, {
                "added": sorted(members[m].email for m in added),
                "removed": sorted(members[m].email for m in current - wanted if m in members)})
        await notify(self.repo.conn, [
            Note(m, "contract.assigned", f"{user.full_name} gave you access to {row.file_name}.",
                 f"/contracts/{row.id}") for m in added if m != user.id])
        return (await self.assignees_of([contract_id])).get(contract_id, [])

    async def upload(self, user: OrgUser, file_name: str, content_type: str, data: bytes,
                     name: str | None, category: str | None) -> models.Contract:
        from app.modules.contracts.files import read_document  # heavy imports (pdf, docx, images)

        doc, images = await asyncio.to_thread(read_document, file_name, data)
        row = await self.create(user, name or file_name, category, "", "uploaded", doc)
        for image_name, (image, image_type) in images.items():  # logos, stamps: shown by the document
            await put_file(self._image_key(row.org_id, row.id, image_name), image, image_type)
        # Every original goes to object storage. If that fails the request fails and the
        # transaction rolls back, so there's never a contract without its file.
        key = f"{user.org_id}/{row.id}/{uuid4().hex}{Path(file_name).suffix.lower()}"
        await put_file(key, data, content_type)
        await self.repo.add_file(InsertContractFileParams(
            contract_id=row.id, file_name=file_name, content_type=content_type, storage_key=key,
            size_bytes=len(data), needs_ocr=doc is None,  # scan or photo: the extraction job runs OCR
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
                              co_author_ids: list[UUID] | None = None, sections: list[str] | None = None
                              ) -> tuple[int, int]:
        """A version entry for a save: who made it (and with whom), what changed, and the text as it now is, so the
        version can be read again later."""
        added, removed = line_diff(old.content, new.content)
        doc = new.content_doc if isinstance(new.content_doc, str) or new.content_doc is None else json.dumps(new.content_doc)
        await self.repo.add_version(
            new.org_id,
            InsertContractVersionParams(
                contract_id=new.id, version=new.version, content_hash=content_hash(new.content), author_id=user.id,
                co_author_ids=co_author_ids or [], lines_added=added, lines_removed=removed, changed_fields=fields,
                sections=sections or [], content=new.content, content_doc=doc,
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
        doc = richdoc.normalize(data.content_doc) if data.content_doc is not None else (
            richdoc.from_markdown(data.content) if data.content is not None else None)
        old_doc = richdoc.doc_of(old.content_doc, old.content)
        content_changed = doc is not None and doc != old_doc
        if content_changed:
            ensure_editable(old)
        content = richdoc.to_text(doc) if doc is not None and content_changed else None
        pending = json.dumps(stage("pending")) if content_changed else None
        row = await self.repo.update_fields(
            UpdateContractFieldsParams(
                content=content, content_doc=json.dumps(doc) if content_changed else None,
                file_name=data.name, category=data.category,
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

            await rooms.text_saved(contract_id, richdoc.doc_of(row.content_doc, row.content), row.version)
        return row

    async def save_live_change(self, author: OrgUser, contract_id: UUID, doc: richdoc.Node,
                               co_author_ids: list[UUID], sections: list[str]) -> tuple[models.Contract, bool] | None:
        """Saves one live co-editing change (FR-COL-02): a version and a `contract.edited` entry for its author, with
        those who edited the same section as co-authors. Unlike update() it is never refused: the live document is
        the latest text, so it saves on top of any save made meanwhile, and saves while an analysis runs.

        Returns the row and whether the analysis (re-run on each change) can start now: not while one is running,
        whose result is about older text, so the room starts it once that one is done. None if the contract is gone."""
        doc = richdoc.normalize(doc)
        content = richdoc.to_text(doc)
        for _ in range(3):  # a REST save can land between the read and the write: write on top of it
            old = await self.repo.get(contract_id, author.org_id)
            if old is None:
                return None
            if doc == richdoc.doc_of(old.content_doc, old.content):
                return old, False
            busy = await active_job_for(contract_id) is not None
            pending = None if busy else json.dumps(stage("pending"))
            row = await self.repo.update_fields(
                UpdateContractFieldsParams(
                    content=content, content_doc=json.dumps(doc), file_name=None, category=None,
                    extraction=pending, compliance=pending, id=contract_id, org_id=author.org_id,
                    expected_version=old.version,
                )
            )
            if row is None:
                continue
            added, removed = await self._record_version(author, old, row, ["content"], co_author_ids, sections)
            await self._log(author, "contract.edited", contract_id, {
                "version": row.version, "lines_added": added, "lines_removed": removed, "sections": sections,
                "co_author_ids": [str(u) for u in co_author_ids],
            })
            return row, not busy
        raise AppError(409, "This contract keeps changing: the live change will be saved on the next try")

    async def choose_document_type(self, user: OrgUser, contract_id: UUID, document_type: str) -> models.Contract:
        """A person sets the kind of document: the analysis keeps it from now on, and runs again with the rules and
        key fields of that kind."""
        old = await self.get_row(user, contract_id)
        row = await self.repo.choose_document_type(contract_id, user.org_id, document_type)
        assert row is not None
        await self._log(user, "contract.document_type_changed", contract_id,
                        {"from": old.document_type, "to": document_type})
        if not await active_job_for(contract_id):
            policy_ids = from_json(row.compliance).get("policy_ids") or []
            await self.start_job(user, contract_id, "extract_clauses", policy_ids, chain_compliance=True)
        return row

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
        ensure_editable(old)
        await self._ensure_idle(contract_id)
        clauses = from_json(old.clauses) or []
        clause = next((c for c in clauses if c.get("clause_id") == clause_id), None)
        if clause is None:
            raise AppError(404, "Clause not found")
        old_text = clause.get("text") or ""
        clause["text"] = data.text
        if data.heading is not None:
            clause["heading"] = data.heading
        # Keep the document in step when the old clause text is found, keeping the formatting around it.
        doc = richdoc.doc_of(old.content_doc, old.content)
        doc = richdoc.replace_text(doc, old_text.strip(), data.text.strip()) or doc
        content = richdoc.to_text(doc)
        compliance = from_json(old.compliance)
        if compliance["status"] != "pending":  # FR-PIPE-06: editing a clause makes the last check stale
            compliance = stage("stale", policy_ids=compliance.get("policy_ids"))
        row = await self.repo.update_clauses(
            UpdateContractClausesParams(
                clauses=json.dumps(clauses), content=content, content_doc=json.dumps(doc),
                compliance=json.dumps(compliance),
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
        ensure_editable(row)
        clause = next((c for c in from_json(row.clauses) or [] if c.get("clause_id") == clause_id), None)
        if clause is None:
            raise AppError(404, "Clause not found")
        findings = [
            f for f in from_json(row.findings) or []
            if any(a.get("clause_id") == clause_id for a in f.get("affected_clauses", []))
        ]
        payload = {
            "clause": {"heading": clean(str(clause.get("heading") or "")), "text": clean(str(clause.get("text") or ""))},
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
        review = None
        if data.status in DECISIONS:
            if user.role not in REVIEWER_ROLES:
                raise AppError(403, "Only an owner or a legal reviewer can approve, reject or request changes")
            note = (data.note or "").strip()
            if data.status == "rejected" and not note:
                raise AppError(422, "Say why the contract is rejected, so its author knows what to change")
            requests = self._clause_requests(old, data) if data.status == "changes_requested" else []
            review = json.dumps({
                "reviewer_id": str(user.id), "reviewer_name": user.full_name, "reviewer_role": user.role,
                "decision": data.status, "note": note or None, "decided_at": datetime.now(UTC).isoformat(),
                "clause_requests": requests,
            }, ensure_ascii=False)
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
                status=data.status, signature=signature, review=review, id=contract_id, org_id=user.org_id,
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

    @staticmethod
    def _clause_requests(row: models.Contract, data: StatusUpdateIn) -> list[dict[str, Any]]:
        """The clauses a reviewer asks to change: each one of this contract's clauses, once, with what to change."""
        if not data.clause_requests:
            raise AppError(422, "Pick at least one clause to change, and say what to change in it")
        clauses = {c.get("clause_id"): c for c in (from_json(row.clauses) or [])}
        requests: dict[str, dict[str, Any]] = {}
        for r in data.clause_requests:
            clause = clauses.get(r.clause_id)
            if clause is None:
                raise AppError(422, f"This contract has no clause {r.clause_id}")
            note = r.note.strip()
            if not note:
                raise AppError(422, "Say what to change in each clause you pick")
            requests[r.clause_id] = {"clause_id": r.clause_id, "heading": clause.get("heading") or "", "note": note}
        return list(requests.values())

    async def _notify_decision(self, user: OrgUser, row: models.Contract) -> None:
        """FR-NOT-01 approval requests: a contract sent for review tells those who decide (owners and legal
        reviewers); a decision tells whoever uploaded the contract, with the reviewer's note. Nobody is told about
        their own action."""
        link = f"/contracts/{row.id}"
        if row.status == "under_review":
            reviewers = await members_except(self.repo.conn, user.org_id, user.id, roles=REVIEWER_ROLES)
            notes = [Note(r, "contract.review_requested", f"{user.full_name} sent {row.file_name} for your review.",
                          link, "approval_requests") for r in reviewers]
        elif row.status in DECISION_WORDS and row.created_by and row.created_by != user.id:
            review = (from_json(row.review) or {}) if row.status in DECISIONS else {}
            note, asked = review.get("note"), len(review.get("clause_requests") or [])
            where = f" in {asked} clause{'s' if asked != 1 else ''}" if asked else ""
            notes = [Note(row.created_by, f"contract.{row.status}",
                          f"{user.full_name} {DECISION_WORDS[row.status]} {row.file_name}{where}."
                          + (f" “{note[:200]}”" if note else ""), link, "approval_requests")]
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
                changed_fields=v.changed_fields, sections=v.sections, kept=bool(v.kept), created_at=v.created_at,
            )
            for v in await self.repo.versions(contract_id, limit, skip)
        ]

    async def changes(self, user: OrgUser, contract_id: UUID) -> ChangesOut:
        """FR-WF-02: the original next to the text under review, every change credited to who made it."""
        row = await self.get_row(user, contract_id)
        kept = [Version(v.version, str(v.author_id) if v.author_id else None, [str(u) for u in v.co_author_ids],
                        v.content or "") for v in await self.repo.kept_texts(row.org_id, contract_id)]
        current = row.content or ""
        if not kept or kept[-1].content != current:  # the text now, when no kept version holds it yet
            kept.append(Version(row.version, None, [], current))
        result = compare(kept)
        names = {str(m.user_id): m.full_name or m.email
                 for m in await OrganizationRepository(self.repo.conn).list_members(user.org_id)}
        return ChangesOut(base_version=result["base_version"], final_version=result["final_version"],
                          rows=[ChangeRow.model_validate(r) for r in result["rows"]],
                          authors=[ChangeAuthor(id=a, name=names.get(a)) for a in result["authors"]])

    async def version(self, user: OrgUser, contract_id: UUID, number: int) -> VersionDetailOut:
        """One version as it was: its text and formatted document, who made it and when."""
        await self.get_row(user, contract_id)
        v = await self.repo.version(user.org_id, contract_id, number)
        if v is None:
            raise AppError(404, "Version not found")
        if v.content is None and v.content_doc is None:
            raise AppError(404, "This version was saved before versions kept their text, so it can't be shown")
        return VersionDetailOut(
            version=v.version, author_id=str(v.author_id) if v.author_id else None,
            co_author_ids=[str(u) for u in v.co_author_ids], sections=v.sections,
            diff_summary=DiffSummary(lines_added=v.lines_added, lines_removed=v.lines_removed,
                                     changed=bool(v.changed_fields)),
            changed_fields=v.changed_fields, created_at=v.created_at, content=v.content or "",
            content_doc=richdoc.doc_of(v.content_doc, v.content or ""),
        )

    @staticmethod
    def _image_key(org_id: UUID, contract_id: UUID, name: str) -> str:
        return f"{org_id}/{contract_id}/images/{name}"

    async def image(self, user: OrgUser, contract_id: UUID, name: str) -> tuple[bytes, str]:
        """One of the pictures the contract's document shows (from its upload, or added in the editor)."""
        await self.get_row(user, contract_id)
        if not richdoc.IMAGE_SRC.match(f"images/{name}"):
            raise AppError(404, "Image not found")
        ext = name.rsplit(".", 1)[1]
        content_type = "image/jpeg" if ext in ("jpg", "jpeg") else f"image/{ext}"
        return await get_file(self._image_key(user.org_id, contract_id, name)), content_type

    async def add_image(self, user: OrgUser, contract_id: UUID, data: bytes) -> str:
        """Stores a picture added in the editor; returns the `src` the document shows it by."""
        await self.get_row(user, contract_id)
        content_type = image_type(data)
        if content_type is None:
            raise AppError(415, "The picture must be a PNG, JPEG, GIF or WebP image")
        name = f"{uuid4().hex}.{IMAGE_EXT[content_type]}"
        await put_file(self._image_key(user.org_id, contract_id, name), data, content_type)
        return f"images/{name}"

    async def _render(self, user: OrgUser, row: models.Contract, title: str | None) -> bytes:
        from app.modules.contracts.pdf import render_pdf

        doc = richdoc.doc_of(row.content_doc, row.content)
        pictures: dict[str, bytes] = {}
        for name in richdoc.image_names(doc):  # printed in place; one that's gone is left out
            try:
                pictures[name] = await get_file(self._image_key(user.org_id, row.id, name))
            except AppError:
                pass
        return await asyncio.to_thread(render_pdf, title, doc, pictures)

    async def latest_file(self, user: OrgUser, contract_id: UUID) -> tuple[bytes, str]:
        """The contract as it is now, as a PDF: the upload with every saved edit in it, shown beside the editor. Made
        the first time a version is asked for, then kept (a version never changes); the upload itself stays as it was.
        Returns the PDF and its file name."""
        row = await self.get_row(user, contract_id)
        key = f"{user.org_id}/{contract_id}/versions/v{row.version}.pdf"
        try:
            data = await get_file(key)
        except AppError as exc:
            if exc.status != 404:
                raise
            data = await self._render(user, row, None)
            await put_file(key, data, "application/pdf")
        stem = Path(row.file_name).stem if Path(row.file_name).suffix.lower() in (".pdf", ".docx", ".txt", ".md") \
            else row.file_name
        return data, f"{stem} (v{row.version}).pdf"

    async def original_file(self, user: OrgUser, contract_id: UUID) -> tuple[bytes, str, str]:
        """The uploaded original as stored (#27): its bytes, content type and file name."""
        await self.get_row(user, contract_id)  # 404 unless it's in the user's organisation
        file = await self.repo.get_file(contract_id)
        if file is None:  # written in the app
            raise AppError(404, "This contract has no original file")
        return await get_file(file.storage_key), file.content_type, file.file_name

    async def export_pdf(self, user: OrgUser, contract_id: UUID) -> tuple[str, bytes]:
        row = await self.get_row(user, contract_id)
        data = await self._render(user, row, row.file_name)
        await self._log(user, "contract.exported", contract_id, {"format": "pdf"})
        return row.file_name, data
