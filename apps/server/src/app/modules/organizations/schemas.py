from typing import Annotated, Literal

from pydantic import BaseModel, EmailStr, Field, StringConstraints

OrgRole = Literal["owner", "legal", "member"]


class OrganizationCreate(BaseModel):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]


class OrganizationOut(BaseModel):
    id: str
    name: str
    role: OrgRole
    # Path of the organisation's picture on this API (changes with each new picture); None: no picture.
    avatar_url: str | None = None


class InviteIn(BaseModel):
    emails: Annotated[list[EmailStr], Field(min_length=1, max_length=50)]
    role: OrgRole = "member"


class InviteResult(BaseModel):
    email: str
    status: Literal["invited", "added", "already_member", "already_invited"]


class InviteOut(BaseModel):
    org_id: str
    results: list[InviteResult]


class MemberOut(BaseModel):
    user_id: str
    role: OrgRole
    email: str
    full_name: str


class RoleUpdate(BaseModel):
    role: OrgRole


class PendingInviteOut(BaseModel):
    id: str
    email: str
    role: OrgRole
    invited_by: str | None
