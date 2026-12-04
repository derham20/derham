from dataclasses import dataclass
from datetime import datetime
from typing import Annotated
from uuid import UUID

from fastapi import Cookie, Depends
from sqlalchemy.ext.asyncio import AsyncConnection

from app.core.config import settings
from app.core.database import engine, get_conn
from app.core.errors import AppError
from app.modules.auth.repository import AuthRepository
from app.modules.auth.service import session_user_id

DbConn = Annotated[AsyncConnection, Depends(get_conn)]

ROLE_RANK = {"viewer": 0, "editor": 1, "admin": 2}


@dataclass
class AuthUser:
    id: UUID
    email: str
    full_name: str
    created_at: datetime
    org_id: UUID | None
    org_name: str | None
    role: str | None


async def load_user(conn: AsyncConnection, session: str | None) -> AuthUser:
    user_id = await session_user_id(session) if session else None
    repo = AuthRepository(conn)
    user = await repo.get_user(user_id) if user_id else None
    if user is None:
        raise AppError(401, "Not authenticated")
    m = await repo.get_membership(user.id)
    return AuthUser(
        id=user.id, email=user.email, full_name=user.full_name, created_at=user.created_at,
        org_id=m.org_id if m else None, org_name=m.org_name if m else None, role=m.role if m else None,
    )


async def get_current_user(
    conn: DbConn,
    session: Annotated[str | None, Cookie(alias=settings.session_cookie)] = None,
) -> AuthUser:
    return await load_user(conn, session)


CurrentUser = Annotated[AuthUser, Depends(get_current_user)]


@dataclass
class OrgUser(AuthUser):
    org_id: UUID
    org_name: str
    role: str


def check_role(user: AuthUser, minimum: str) -> OrgUser:
    if user.org_id is None or user.role is None or user.org_name is None:
        raise AppError(403, "Create or join an organisation first")
    if ROLE_RANK[user.role] < ROLE_RANK[minimum]:
        raise AppError(403, f"This action needs the {minimum} role")
    return OrgUser(**vars(user))


def require_role(minimum: str):
    """Dependency: the user belongs to an org with at least `minimum` role (viewer < editor < admin)."""

    async def dep(user: CurrentUser) -> OrgUser:
        return check_role(user, minimum)

    return dep


async def stream_viewer(session: Annotated[str | None, Cookie(alias=settings.session_cookie)] = None) -> OrgUser:
    """Like Viewer, but releases its DB connection at once: streams stay open for minutes."""
    async with engine.connect() as conn:
        return check_role(await load_user(conn, session), "viewer")


Viewer = Annotated[OrgUser, Depends(require_role("viewer"))]
Editor = Annotated[OrgUser, Depends(require_role("editor"))]
Admin = Annotated[OrgUser, Depends(require_role("admin"))]
StreamViewer = Annotated[OrgUser, Depends(stream_viewer)]
