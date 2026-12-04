"""The live co-editing WebSocket (FR-COL-02): the Yjs sync and awareness protocol for one contract.

Close codes the client shows as "denied": 4401 not signed in, 4403 not allowed (another site, or no organisation),
4404 contract not found in the user's organisation, or not one this user may open (FR-ACC-01).
"""

import asyncio
from uuid import UUID

from fastapi import APIRouter, WebSocket

from app.api.dependencies import DbConn, Member, check_role, load_user
from app.core.config import settings
from app.core.database import engine
from app.core.errors import AppError
from app.modules.collab.rooms import Peer, rooms
from app.modules.contracts.access import viewer_of
from app.modules.contracts.repository import ContractRepository

router = APIRouter(tags=["collab"])


@router.post("/contracts/{contract_id}/collab/save")
async def save_now(contract_id: UUID, user: Member, conn: DbConn) -> dict[str, int]:
    """Saves what's been typed live right away (the Save button), instead of on the next pause. Each edit is still
    credited to whoever made it. Returns the contract's version after it."""
    row = await ContractRepository(conn).get_for(contract_id, user.org_id, viewer_of(user))
    if row is None:
        raise AppError(404, "Contract not found")
    room = rooms.get(contract_id)
    if room is None or room.org_id != user.org_id:
        return {"version": row.version}
    await room.flush()
    return {"version": room.version}


@router.websocket("/contracts/{contract_id}/collab")
async def collab(websocket: WebSocket, contract_id: UUID) -> None:
    await websocket.accept()
    # Browsers don't apply CORS to WebSockets: refuse pages from other sites using the visitor's cookie.
    origin = websocket.headers.get("origin")
    if origin is not None and origin not in settings.cors_origins:
        await websocket.close(code=4403, reason="Not allowed from this site")
        return
    try:
        # Its own short connection: the socket stays open for hours and must not hold one.
        async with engine.connect() as conn:
            user = check_role(await load_user(conn, websocket.cookies.get(settings.session_cookie)), "member")
            allowed = await ContractRepository(conn).get_for(contract_id, user.org_id, viewer_of(user))
    except AppError as exc:
        await websocket.close(code=4401 if exc.status == 401 else 4403, reason=exc.message)
        return
    if allowed is None:  # checked on every join: an open room doesn't let in someone without access
        await websocket.close(code=4404, reason="Contract not found")
        return

    peer = Peer(websocket, user)
    room = await rooms.join(contract_id, user, peer)
    if room is None:
        await websocket.close(code=4404, reason="Contract not found")
        return
    try:
        await room.welcome(peer)
        while True:
            message = await websocket.receive()
            if message["type"] == "websocket.disconnect":
                break
            if data := message.get("bytes"):
                await room.receive(peer, data)
    finally:
        # Shielded: a dropped connection can cancel this handler, and the save on leaving must still finish.
        await asyncio.shield(rooms.leave(room, peer))
