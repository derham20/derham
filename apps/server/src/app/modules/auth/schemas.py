from datetime import datetime
from typing import Annotated

from pydantic import BaseModel, EmailStr, Field, StringConstraints

Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
Password = Annotated[str, Field(min_length=8, max_length=128)]


class RegisterIn(BaseModel):
    email: EmailStr
    password: Password
    full_name: Name


class LoginIn(BaseModel):
    email: EmailStr
    password: Annotated[str, Field(max_length=128)]


class ChangePasswordIn(BaseModel):
    current_password: Annotated[str, Field(max_length=128)]
    new_password: Password


class UpdateProfileIn(BaseModel):
    full_name: Name


class UserOut(BaseModel):
    id: str
    email: str
    full_name: str
    created_at: datetime
    # True when registration auto-joined an org through a pending invite (skips onboarding).
    joined_org: bool = False
    # Set on /auth/me so the app shell can send org-less users to onboarding.
    org_id: str | None = None
    # Returned on /auth/login and /auth/register for iframe clients (e.g. Word Add-in) that authenticate via Bearer.
    access_token: str | None = None


class StatusOut(BaseModel):
    status: str
