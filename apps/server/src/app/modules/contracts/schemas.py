from datetime import datetime
from uuid import UUID
from typing import Annotated, Any, Literal

from pydantic import BaseModel, Field, StringConstraints

from app.modules.contracts.doctypes import DocumentType

ContractStatus = Literal["draft", "under_review", "changes_requested", "approved", "rejected", "signed",
                         "processing_failed"]


class ClauseRequestIn(BaseModel):
    """FR-WF-02: a change a reviewer asks for in one clause."""
    clause_id: Annotated[str, Field(min_length=1, max_length=64)]
    note: Annotated[str, Field(min_length=1, max_length=2000)]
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


class AssigneeOut(BaseModel):
    """Someone an owner gave access to a contract (FR-ACC-01)."""
    id: str
    full_name: str
    email: str
    assigned_at: datetime


class AssigneesIn(BaseModel):
    """The full list of people who should have the contract; it replaces the current one."""
    user_ids: Annotated[list[UUID], Field(max_length=500)]


class ContractOut(BaseModel):
    # The frontend reads the id as `_id` (ContractDocument in actions/contracts.ts).
    id: str = Field(serialization_alias="_id")
    file_name: str
    file_id: str
    created_by: str | None
    category: str | None
    document_type: str | None = None  # what kind of document it is (the analysis's reading, or a person's choice)
    document_type_locked: bool = False  # a person chose it: re-analysis keeps it
    # What the analysis read about the document as a whole: parties, international or not, currencies, and the key
    # fields of its type ({key, label, value, excerpt, clause_id}), shown first on the contract page.
    profile: dict[str, Any] | None = None
    content: str  # the text, for reading and analysis
    content_doc: dict[str, Any]  # the formatted document: what the editor shows and edits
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
    # FR-WF-02: the last review decision: reviewer_id, reviewer_name, reviewer_role, decision, note, decided_at.
    review: dict[str, Any] | None = None
    active_job: ActiveJob | None = None
    # Who else may open it besides the owners and its uploader (FR-ACC-01).
    assignees: list[AssigneeOut] = []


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


class DocumentTypeIn(BaseModel):
    document_type: DocumentType


class ContractUpdateIn(BaseModel):
    content: Annotated[str, Field(max_length=MAX_CONTENT_CHARS)] | None = None  # Markdown, when there's no document
    content_doc: dict[str, Any] | None = None  # the formatted document (wins over content)
    name: FileName | None = None
    category: Category | None = None
    expected_version: Annotated[int, Field(ge=1)]


class ClauseUpdateIn(BaseModel):
    text: Annotated[str, Field(min_length=1, max_length=50_000)]
    heading: Annotated[str, StringConstraints(strip_whitespace=True, max_length=300)] | None = None
    expected_version: Annotated[int, Field(ge=1)] | None = None


# A drawn signature as a data URL from the signature pad (FR-SIGN-01). ~1 MB cap.
SignatureImage = Annotated[str, StringConstraints(pattern=r"^data:image/(png|jpeg);base64,[A-Za-z0-9+/=]+$", max_length=1_400_000)]


class StatusUpdateIn(BaseModel):
    status: ContractStatus
    expected_version: Annotated[int, Field(ge=1)] | None = None
    signature_image: SignatureImage | None = None
    # FR-WF-02: the reviewer's note on a decision (required to reject: what to change).
    note: Annotated[str, Field(max_length=2000)] | None = None
    # FR-WF-02: on changes_requested, the clauses to change, each with what to change (at least one).
    clause_requests: Annotated[list[ClauseRequestIn], Field(max_length=100)] = []


TreatmentAction = Literal["extract_clauses", "compliance_check", "retry_extraction", "retry_compliance"]


class TreatmentStatusOut(BaseModel):
    extraction: StageState
    compliance: StageState
    treated: bool
    next_action: TreatmentAction | None
    active_job: ActiveJob | None


class DiffSummary(BaseModel):
    lines_added: int
    lines_removed: int
    changed: bool


class VersionOut(BaseModel):
    id: str
    version: int
    content_hash: str
    author_id: str | None
    co_author_ids: list[str]  # who edited this version with the author, live in the same section
    diff_summary: DiffSummary
    changed_fields: list[str]
    sections: list[str] = []  # the sections a live change touched
    kept: bool = False  # its text is kept: it can be opened (GET /contract/{id}/versions/{version})
    created_at: datetime


class ChangeLeft(BaseModel):
    """A line of the original. removed_by/removed_in: who removed it, in which version (when it is gone)."""
    text: str
    removed_by: list[str] = []
    removed_in: int | None = None


class ChangeRight(BaseModel):
    """A line of the version under review. added_by/added_in: who wrote it, in which version (when it's new)."""
    text: str
    added_by: list[str] = []
    added_in: int | None = None


class ChangeRow(BaseModel):
    kind: Literal["same", "added", "removed", "changed"]
    left: ChangeLeft | None = None
    right: ChangeRight | None = None


class ChangeAuthor(BaseModel):
    id: str
    name: str | None  # None: no longer in the organisation


class ChangesOut(BaseModel):
    """FR-WF-02: the original and the version under review side by side, each change credited to its author."""
    base_version: int | None
    final_version: int | None
    rows: list[ChangeRow]
    authors: list[ChangeAuthor]


class VersionDetailOut(BaseModel):
    """One version as it was, to read it again."""

    version: int
    author_id: str | None
    co_author_ids: list[str]
    sections: list[str]
    diff_summary: DiffSummary
    changed_fields: list[str]
    created_at: datetime
    content: str
    content_doc: dict[str, Any]


class RegenerationOut(BaseModel):
    text: str
    rationale: str
    addressed_finding_ids: list[str]


class MessageOut(BaseModel):
    message: str
