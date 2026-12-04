from datetime import datetime
from uuid import UUID
from typing import Annotated, Any, Literal

from pydantic import BaseModel, Field, StringConstraints

ContractStatus = Literal["draft", "under_review", "approved", "rejected", "signed", "processing_failed"]
StageStatus = Literal["pending", "running", "done", "failed", "stale"]
SortBy = Literal["created_at", "last_updated", "file_name", "status"]


class StageState(BaseModel):
    status: StageStatus
    error: str | None = None
    updated_at: datetime
    policy_ids: list[str] | None = None


class ActiveJob(BaseModel):
    job_id: str
    job_type: Literal["extract_clauses", "compliance_check"]
    status: Literal["pending", "running", "completed", "failed"]
    progress: int
    stage_message: str | None = None
    result: Any = None
    error: str | None = None


class ContractOut(BaseModel):
    # The frontend reads the id as `_id` (ContractDocument in actions/contracts.ts).
    id: str = Field(serialization_alias="_id")
    file_name: str
    file_id: str
    created_by: str | None
    category: str | None
    content: str
    status: ContractStatus
    version: int
    created_at: datetime
    uploaded_at: datetime
    last_updated: datetime
    clauses: list[dict[str, Any]]
    findings: list[dict[str, Any]]
    risks: list[dict[str, Any]]
    metrics: dict[str, Any] | None
    compliance_score: float | None
    executive_summary: str | None
    recommendation: str | None
    extraction: StageState
    compliance: StageState
    signature: dict[str, Any] | None
    active_job: ActiveJob | None = None


MAX_CONTENT_CHARS = 500_000
FileName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=255)]
Category = Annotated[str, StringConstraints(strip_whitespace=True, max_length=100)]


class ContractContentIn(BaseModel):
    content: Annotated[str, Field(min_length=1, max_length=MAX_CONTENT_CHARS)]
    file_name: FileName
    category: Category | None = None


class DashboardStatsOut(BaseModel):
    # camelCase on purpose: matches DashboardStats in actions/contracts.ts.
    totalContracts: int
    pendingContracts: int
    completedContracts: int
    discardedContracts: int
    untreatedContracts: int
    myContracts: int


class ComplianceCheckIn(BaseModel):
    policy_ids: list[UUID] | None = None


class JobStarted(BaseModel):
    job_id: str


class MessageOut(BaseModel):
    message: str
