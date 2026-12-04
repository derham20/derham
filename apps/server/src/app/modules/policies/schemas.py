"""FR-POL-01..05. The shapes mirror apps/client/src/actions/policies.ts (the frontend is the contract)."""

from datetime import datetime
from typing import Annotated, Any, Literal
from uuid import uuid4

from pydantic import BaseModel, ConfigDict, Field

PolicyStatus = Literal["draft", "active", "archived", "deleted"]
EditableStatus = Literal["draft", "active", "archived"]  # a new policy can't start deleted

Name = Annotated[str, Field(min_length=1, max_length=200)]
Short = Annotated[str, Field(min_length=1, max_length=100)]
Description = Annotated[str, Field(max_length=4000)]


class ClauseIn(BaseModel):
    clause_id: Annotated[str, Field(min_length=1, max_length=100)] = Field(
        default_factory=lambda: f"pc-{uuid4().hex[:12]}")
    title: Annotated[str, Field(min_length=1, max_length=300)]
    text: Annotated[str, Field(min_length=1, max_length=20_000)]
    numeric_limits: dict[str, int | float] | None = None
    mandatory: bool = False


class ClauseOut(BaseModel):
    # Seed clauses also carry `rule` (severity, sanction, legal basis with source links): passed through as is.
    model_config = ConfigDict(extra="allow")

    clause_id: str
    title: str
    text: str
    numeric_limits: dict[str, int | float] | None = None
    mandatory: bool = False


class PolicyCreate(BaseModel):
    name: Name
    country: Short = "Algeria"
    policy_type: Short
    description: Description | None = None
    clauses: Annotated[list[ClauseIn], Field(max_length=300)] = []
    status: EditableStatus = "draft"


class PolicyUpdate(BaseModel):
    name: Name | None = None
    description: Description | None = None
    clauses: Annotated[list[ClauseIn], Field(max_length=300)] | None = None
    # The client's status dialog offers "deleted" too: it deletes the policy, like DELETE /policies/{id}.
    status: PolicyStatus | None = None


class PolicyOut(BaseModel):
    id: str
    name: str
    country: str
    policy_type: str
    description: str | None = None
    version: int
    clauses: list[ClauseOut]
    created_by: str
    created_at: datetime
    updated_at: datetime
    status: PolicyStatus
    source_policy_id: str | None = None
    # Not in the client type yet: true for the shared library (read-only, import a copy to change it).
    shared: bool = False


class PolicyFacets(BaseModel):
    countries: list[str]
    policy_types: list[str]


class PolicyImport(BaseModel):
    source_policy_id: str
    custom_name: Name


class DiscoveredClause(BaseModel):
    title: Annotated[str, Field(min_length=1, max_length=300)]
    text: Annotated[str, Field(min_length=1, max_length=20_000)]


class DiscoveredPolicy(BaseModel):
    name: Name
    description: Description | None = None
    country: Short
    policy_type: Short
    source_url: Annotated[str, Field(max_length=2000)]
    source_title: Annotated[str, Field(max_length=1000)]
    clauses: Annotated[list[DiscoveredClause], Field(max_length=300)] = []


class BulkCreateResult(BaseModel):
    created: list[PolicyOut]
    skipped: list[str]


class DiscoverIn(BaseModel):
    country: Short
    policy_type: Short


class DeletedOut(BaseModel):
    detail: str


def clause_dicts(clauses: list[ClauseIn]) -> list[dict[str, Any]]:
    return [c.model_dump(exclude_none=True) for c in clauses]
