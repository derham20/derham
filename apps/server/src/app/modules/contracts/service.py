import asyncio
import hashlib
import json
from datetime import UTC, datetime
from typing import Any
from uuid import UUID

from app.api.dependencies import OrgUser
from app.core.errors import AppError
from app.generated.db import models
from app.generated.db.contracts import CreateContractParams, InsertContractVersionParams, ListContractsParams
from app.modules.activity.service import log_activity
from app.modules.jobs.store import active_job_for, create_job, spawn
from app.modules.contracts.repository import ContractRepository
from app.modules.contracts.schemas import ActiveJob, ContractOut, DashboardStatsOut, StageState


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


class ContractService:
    def __init__(self, repo: ContractRepository):
        self.repo = repo

    async def get_row(self, user: OrgUser, contract_id: UUID) -> models.Contract:
        row = await self.repo.get(contract_id, user.org_id)
        if row is None:
            raise AppError(404, "Contract not found")
        return row

    async def list(self, user: OrgUser, status: str | None, sort: str, skip: int, limit: int) -> list[models.Contract]:
        return await self.repo.list(ListContractsParams(org_id=user.org_id, status=status, sort=sort, off=skip, lim=limit))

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
                lines_added=len(content.splitlines()), lines_removed=0, changed_fields=["content"],
            )
        )
        await log_activity(
            self.repo.conn, org_id=user.org_id, actor_id=user.id, action_type=f"contract.{source}",
            target_type="contract", target_id=str(row.id), metadata={"file_name": file_name},
        )
        return row

    async def delete(self, user: OrgUser, contract_id: UUID) -> None:
        row = await self.get_row(user, contract_id)
        await self.repo.delete(contract_id, user.org_id)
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
        if text is None:  # scan or photo: the extraction job runs OCR on the stored file
            await self.repo.add_file(row.id, file_name, content_type, data)
        return row

    async def start_job(self, user: OrgUser, contract_id: UUID, kind: str,
                        policy_ids: list[str] | None = None, chain_compliance: bool = False) -> str:
        from app.modules.contracts.pipeline import run_compliance, run_extraction  # avoids an import cycle

        row = await self.get_row(user, contract_id)
        if kind == "compliance_check" and from_json(row.extraction)["status"] != "done":
            raise AppError(409, "Extract the clauses before running the compliance check")
        job_id = await create_job(user.org_id, kind, contract_id)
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
