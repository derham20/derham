from typing import Annotated, Any
from uuid import UUID

from fastapi import APIRouter, Query, WebSocket, WebSocketDisconnect
from pydantic import BaseModel

from app.api.dependencies import CurrentUser, DbConn, load_user
from app.core.config import settings
from app.core.database import engine
from app.core.errors import AppError
from app.modules.notifications.hub import hub
from app.modules.notifications.repository import NotificationRepository
from app.modules.notifications.service import to_out

router = APIRouter(prefix="/notifications", tags=["notifications"])


class NotificationOut(BaseModel):
    id: str
    type: str
    body: str
    link: str | None
    read: bool
    created_at: str


class InboxOut(BaseModel):
    notifications: list[NotificationOut]
    unread_count: int


class MarkedOut(BaseModel):
    marked_read: int


class PreferencesOut(BaseModel):
    contract_updates: bool
    policy_changes: bool
    approval_requests: bool


class PreferencesIn(BaseModel):
    contract_updates: bool | None = None
    policy_changes: bool | None = None
    approval_requests: bool | None = None


def prefs_out(p: Any) -> PreferencesOut:
    return PreferencesOut(contract_updates=p.contract_updates, policy_changes=p.policy_changes,
                          approval_requests=p.approval_requests)


@router.get("")
async def inbox(user: CurrentUser, conn: DbConn, limit: Annotated[int, Query(ge=1, le=100)] = 30) -> InboxOut:
    """FR-NOT-01: newest first, with the unread count. New ones arrive live on /notifications/ws."""
    repo = NotificationRepository(conn)
    return InboxOut(notifications=[NotificationOut(**to_out(n)) for n in await repo.inbox(user.id, limit)],
                    unread_count=await repo.unread_count(user.id))


@router.post("/read-all")
async def mark_all_read(user: CurrentUser, conn: DbConn) -> MarkedOut:
    return MarkedOut(marked_read=await NotificationRepository(conn).mark_all_read(user.id))


@router.post("/{notification_id}/read")
async def mark_read(notification_id: UUID, user: CurrentUser, conn: DbConn) -> NotificationOut:
    row = await NotificationRepository(conn).mark_read(notification_id, user.id)
    if row is None:
        raise AppError(404, "Notification not found")
    return NotificationOut(**to_out(row))


@router.get("/preferences")
async def get_preferences(user: CurrentUser, conn: DbConn) -> PreferencesOut:
    return prefs_out(await NotificationRepository(conn).preferences(user.id))


@router.patch("/preferences")
async def update_preferences(data: PreferencesIn, user: CurrentUser, conn: DbConn) -> PreferencesOut:
    repo = NotificationRepository(conn)
    prefs = await repo.preferences(user.id)
    for field, value in data.model_dump(exclude_none=True).items():
        setattr(prefs, field, value)
    return prefs_out(await repo.save_preferences(prefs))


@router.websocket("/ws")
async def live(websocket: WebSocket) -> None:
    """Pushes {type: "notification", notification} the moment one is saved for the signed-in user.

    Signed in by the session cookie. Browsers don't send it (SameSite=Lax) on a socket opened from another
    site, so another site can't listen in on a user's notifications."""
    try:
        async with engine.connect() as conn:
            user = await load_user(conn, websocket.cookies.get(settings.session_cookie))
    except AppError:
        await websocket.close(code=4401)  # before accept(): the browser sees a refused handshake
        return
    await websocket.accept()
    await hub.ensure_listening()
    user_id = str(user.id)
    hub.add(user_id, websocket)
    try:
        while True:
            await websocket.receive_text()  # the client sends nothing; this just waits for it to leave
    except WebSocketDisconnect:
        pass
    finally:
        hub.remove(user_id, websocket)
