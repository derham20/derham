from typing import Annotated, Any
from uuid import UUID

from fastapi import APIRouter
from pydantic import BaseModel, Field

from app.api.dependencies import DbConn, Member
from app.modules.copilot import service

router = APIRouter(tags=["copilot"])


class AcceptIn(BaseModel):
    # The proposal as the user edited it before accepting; absent: the assistant's text as proposed.
    text: Annotated[str, Field(max_length=8000)] | None = None


@router.post("/contract/{contract_id}/proposals/{proposal_id}/accept")
async def accept_proposal(contract_id: UUID, proposal_id: UUID, user: Member, conn: DbConn,
                          data: AcceptIn | None = None) -> dict[str, Any]:
    """FR-AI-13: anyone who can open the contract. The assistant types the edit into the live document (everyone
    with it open watches it appear), then it is saved as a version by this user. 409 when the text changed since."""
    return await service.accept(conn, user, contract_id, proposal_id, data.text if data else None)


@router.post("/contract/{contract_id}/proposals/{proposal_id}/reject")
async def reject_proposal(contract_id: UUID, proposal_id: UUID, user: Member, conn: DbConn) -> dict[str, Any]:
    return await service.reject(conn, user, contract_id, proposal_id)


@router.post("/contract/{contract_id}/proposals/{proposal_id}/undo")
async def undo_proposal(contract_id: UUID, proposal_id: UUID, user: Member, conn: DbConn) -> dict[str, Any]:
    """Types back what an accepted edit replaced (or removes what it inserted)."""
    return await service.undo(conn, user, contract_id, proposal_id)
