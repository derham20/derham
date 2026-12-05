import dataclasses
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncConnection

from app.core.crypto import OrgKeys, org_keys
from app.generated.db import models
from app.generated.db.edit_proposals import AsyncQuerier, CreateEditProposalParams, DecideEditProposalParams

# Encryption at rest (core/crypto.py, FR-SEC-01): a proposal quotes the contract and rewrites it.
SEALED = ("target", "new_text", "rationale", "applied_text")


def _open(keys: OrgKeys, row: models.EditProposal) -> models.EditProposal:
    return dataclasses.replace(row, **{f: keys.open(getattr(row, f), f"edit_proposals.{f}") for f in SEALED})


class ProposalRepository:
    def __init__(self, conn: AsyncConnection):
        self.q = AsyncQuerier(conn)

    @staticmethod
    async def _opened(row: models.EditProposal | None) -> models.EditProposal | None:
        return _open(await org_keys(row.org_id), row) if row is not None else None

    async def create(self, params: CreateEditProposalParams) -> models.EditProposal:
        keys = await org_keys(params.org_id)
        sealed = dataclasses.replace(params, **{f: keys.seal(getattr(params, f), f"edit_proposals.{f}") or ""
                                                for f in ("target", "new_text", "rationale")})
        row = await self.q.create_edit_proposal(sealed)
        assert row is not None
        return _open(keys, row)

    async def get(self, proposal_id: UUID, contract_id: UUID, org_id: UUID) -> models.EditProposal | None:
        return await self._opened(await self.q.get_edit_proposal(id=proposal_id, contract_id=contract_id,
                                                                 org_id=org_id))

    async def for_session(self, session_id: UUID) -> list[models.EditProposal]:
        rows = [p async for p in self.q.list_session_proposals(session_id=session_id)]
        return [_open(await org_keys(p.org_id), p) for p in rows]

    async def decide(self, proposal_id: UUID, status: str, user_id: UUID, applied_text: str | None = None,
                     applied_version: int | None = None, *, org_id: UUID) -> models.EditProposal | None:
        """None when it was no longer pending (decided meanwhile, e.g. a second click)."""
        keys = await org_keys(org_id)
        return await self._opened(await self.q.decide_edit_proposal(DecideEditProposalParams(
            status=status, decided_by=user_id, applied_text=keys.seal(applied_text, "edit_proposals.applied_text"),
            applied_version=applied_version, id=proposal_id)))

    async def undo(self, proposal_id: UUID, user_id: UUID, applied_version: int | None) -> models.EditProposal | None:
        return await self._opened(await self.q.undo_edit_proposal(decided_by=user_id, applied_version=applied_version,
                                                                  id=proposal_id))
