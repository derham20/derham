from typing import Annotated, Literal

from pydantic import BaseModel, EmailStr, Field, StringConstraints

OrgRole = Literal["admin", "editor", "viewer"]


class OrganizationCreate(BaseModel):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]


class OrganizationOut(BaseModel):
    id: str
    name: str
    role: OrgRole


class InviteIn(BaseModel):
    emails: Annotated[list[EmailStr], Field(min_length=1, max_length=50)]
    role: OrgRole = "editor"


class InviteResult(BaseModel):
    email: str
    status: Literal["invited", "added", "already_member", "already_invited"]


class InviteOut(BaseModel):
    org_id: str
    results: list[InviteResult]
