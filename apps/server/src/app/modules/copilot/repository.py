from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncConnection

from app.generated.db import models
from app.generated.db.edit_proposals import AsyncQuerier, CreateEditProposalParams, DecideEditProposalParams


class ProposalRepository:
    def __init__(self, conn: AsyncConnection):
        self.q = AsyncQuerier(conn)

    async def create(self, params: CreateEditProposalParams) -> models.EditProposal:
        row = await self.q.create_edit_proposal(params)
        assert row is not None
        return row

    async def get(self, proposal_id: UUID, contract_id: UUID, org_id: UUID) -> models.EditProposal | None:
        return await self.q.get_edit_proposal(id=proposal_id, contract_id=contract_id, org_id=org_id)

    async def for_session(self, session_id: UUID) -> list[models.EditProposal]:
        return [p async for p in self.q.list_session_proposals(session_id=session_id)]

    async def decide(self, proposal_id: UUID, status: str, user_id: UUID, applied_text: str | None = None,
                     applied_version: int | None = None) -> models.EditProposal | None:
        """None when it was no longer pending (decided meanwhile, e.g. a second click)."""
        return await self.q.decide_edit_proposal(DecideEditProposalParams(
            status=status, decided_by=user_id, applied_text=applied_text, applied_version=applied_version,
            id=proposal_id))

    async def undo(self, proposal_id: UUID, user_id: UUID, applied_version: int | None) -> models.EditProposal | None:
        return await self.q.undo_edit_proposal(decided_by=user_id, applied_version=applied_version, id=proposal_id)
