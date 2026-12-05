"""FR-AI-13: the assistant proposes edits in the chat; someone who can open the contract accepts one, and the
assistant types it into the live document (collab/rooms.py, Room.type_edit) where everyone watching sees it appear.
It is saved as a contract version by whoever accepted it, like any other edit."""

import logging
from typing import Any
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncConnection

from app.api.dependencies import OrgUser
from app.core.database import engine
from app.core.errors import AppError
from app.generated.db import models
from app.generated.db.edit_proposals import CreateEditProposalParams
from app.modules.activity.service import log_activity
from app.modules.contracts.access import viewer_of
from app.modules.contracts.repository import ContractRepository
from app.modules.copilot.edits import apply_edit, find_exact
from app.modules.copilot.repository import ProposalRepository
from app.modules.documents import richdoc

log = logging.getLogger(__name__)

READ_ONLY = {"approved", "signed"}  # FR-WF-01: the text is settled once approved
KINDS = {"replace", "insert", "delete"}
MAX_TARGET, MAX_NEW = 4000, 8000


def to_out(p: models.EditProposal, contract_name: str | None = None) -> dict[str, Any]:
    return {
        "id": str(p.id), "contract_id": str(p.contract_id), "contract_name": contract_name, "kind": p.kind,
        "target": p.target, "new_text": p.new_text, "rationale": p.rationale, "status": p.status,
        "base_version": p.base_version, "applied_text": p.applied_text, "applied_version": p.applied_version,
        "created_at": p.created_at.isoformat(),
    }


async def propose(user: OrgUser, args: dict[str, Any], current: UUID | None,
                  session_id: UUID | None) -> tuple[str, dict[str, Any] | None]:
    """The propose_edit tool: checks the edit can be made, saves it, and returns (what to tell the model, the
    proposal to show the user). A misquote goes back to the model to correct, never to the user."""
    kind = str(args.get("kind") or "replace")
    target = str(args.get("target") or "").strip()[:MAX_TARGET]
    new_text = str(args.get("new_text") or "").strip()[:MAX_NEW]
    rationale = str(args.get("rationale") or "").strip()[:1000]
    if kind not in KINDS:
        return "kind must be replace, insert or delete.", None
    if kind != "delete" and not new_text:
        return "new_text is empty: give the text to write.", None
    async with engine.begin() as conn:
        row = await _contract(conn, user, args.get("contract"), current)
        if row is None:
            return ("No contract to edit: the chat isn't about one and none matches that name. Ask the user which "
                    "contract, or use list_my_contracts."), None
        if row.status in READ_ONLY:
            return (f"{row.file_name} is {row.status}: its text can't change any more. Tell the user instead of "
                    "proposing."), None
        doc = richdoc.doc_of(row.content_doc, row.content)
        exact = find_exact(doc, target)
        if exact is None or apply_edit(doc, kind, exact, new_text) is None:  # type: ignore[arg-type]
            return ("That target isn't in the contract word for word. Copy the exact words from the contract text "
                    "(one sentence or clause) and call propose_edit again."), None
        proposal = await ProposalRepository(conn).create(CreateEditProposalParams(
            contract_id=row.id, org_id=user.org_id, session_id=session_id, requested_by=user.id, kind=kind,
            target=exact, new_text=new_text, rationale=rationale, base_version=row.version))
    return (f"Shown to the user as a card they accept or reject (proposal {proposal.id}). Don't repeat the new "
            "text: say in a sentence or two what it changes and why, with the articles behind it. Never say it is "
            "applied."), to_out(proposal, row.file_name)


async def _contract(conn: AsyncConnection, user: OrgUser, name: Any, current: UUID | None) -> models.Contract | None:
    repo = ContractRepository(conn)
    if name and str(name).strip():
        from app.modules.chat.service import _contracts  # the same access-checked list the chat tools use

        wanted = str(name).strip().lower()
        rows = await _contracts(user, None)
        match = next((c for c in rows if str(c.id) == wanted or c.file_name.lower() == wanted), None) or next(
            (c for c in rows if wanted in c.file_name.lower()), None)
        if match is not None:
            return match
    return await repo.get_for(current, user.org_id, viewer_of(user)) if current else None


async def accept(conn: AsyncConnection, user: OrgUser, contract_id: UUID, proposal_id: UUID,
                 text: str | None) -> dict[str, Any]:
    row, proposal = await _decidable(conn, user, contract_id, proposal_id)
    written = (text if text is not None else proposal.new_text).strip()
    if proposal.kind != "delete" and not written:
        raise AppError(422, "Write the new text, or reject the proposal")
    version = await _write(user, row, proposal.kind, proposal.target, written)
    repo = ProposalRepository(conn)
    if version is None:
        # Its own transaction: the 409 below rolls back the request's, and the card must stay "out of date".
        async with engine.begin() as own:
            await ProposalRepository(own).decide(proposal.id, "stale", user.id, org_id=user.org_id)
        raise AppError(409, "The contract changed since this edit was proposed. Ask the assistant again.")
    decided = await repo.decide(proposal.id, "accepted", user.id, written, version, org_id=user.org_id)
    if decided is None:
        raise AppError(409, "This proposal was already decided")
    await log_activity(conn, org_id=user.org_id, actor_id=user.id, action_type="contract.ai_edit_accepted",
                       target_type="contract", target_id=str(contract_id),
                       metadata={"proposal_id": str(proposal.id), "kind": proposal.kind, "version": version})
    return to_out(decided, row.file_name)


async def reject(conn: AsyncConnection, user: OrgUser, contract_id: UUID, proposal_id: UUID) -> dict[str, Any]:
    row, proposal = await _decidable(conn, user, contract_id, proposal_id, allow_read_only=True)
    decided = await ProposalRepository(conn).decide(proposal.id, "rejected", user.id, org_id=user.org_id)
    if decided is None:
        raise AppError(409, "This proposal was already decided")
    return to_out(decided, row.file_name)


async def undo(conn: AsyncConnection, user: OrgUser, contract_id: UUID, proposal_id: UUID) -> dict[str, Any]:
    """Puts back what an accepted edit replaced: typed back in the same way."""
    row = await _open(conn, user, contract_id)
    proposal = await ProposalRepository(conn).get(proposal_id, contract_id, user.org_id)
    if proposal is None:
        raise AppError(404, "Proposal not found")
    if proposal.status != "accepted" or proposal.applied_text is None:
        raise AppError(409, "Only an accepted edit can be undone")
    if proposal.kind == "delete":
        raise AppError(409, "A deleted passage can't be put back from here: restore it from the contract's history")
    if proposal.kind == "replace":
        version = await _write(user, row, "replace", proposal.applied_text, proposal.target)
    else:
        version = await _write(user, row, "delete", proposal.applied_text, "")
    if version is None:
        raise AppError(409, "The text changed since this edit: undo it by hand, or from the contract's history")
    undone = await ProposalRepository(conn).undo(proposal.id, user.id, version)
    if undone is None:
        raise AppError(409, "Only an accepted edit can be undone")
    await log_activity(conn, org_id=user.org_id, actor_id=user.id, action_type="contract.ai_edit_undone",
                       target_type="contract", target_id=str(contract_id),
                       metadata={"proposal_id": str(proposal.id), "version": version})
    return to_out(undone, row.file_name)


async def _open(conn: AsyncConnection, user: OrgUser, contract_id: UUID) -> models.Contract:
    row = await ContractRepository(conn).get_for(contract_id, user.org_id, viewer_of(user))
    if row is None:
        raise AppError(404, "Contract not found")
    return row


async def _decidable(conn: AsyncConnection, user: OrgUser, contract_id: UUID, proposal_id: UUID,
                     allow_read_only: bool = False) -> tuple[models.Contract, models.EditProposal]:
    row = await _open(conn, user, contract_id)
    if row.status in READ_ONLY and not allow_read_only:
        raise AppError(409, f"This contract is {row.status}: its text can't change any more")
    proposal = await ProposalRepository(conn).get(proposal_id, contract_id, user.org_id)
    if proposal is None:
        raise AppError(404, "Proposal not found")
    if proposal.status != "pending":
        raise AppError(409, f"This proposal was already {proposal.status}")
    return row, proposal


async def _write(user: OrgUser, row: models.Contract, kind: str, target: str, new_text: str) -> int | None:
    """Makes the edit and returns the contract's new version, or None when the text isn't there any more.

    Someone has the contract open (the chat's preview does): the assistant types it into the live room and the
    room saves it. Otherwise it is saved straight away, committed before the re-analysis starts reading it."""
    from app.modules.collab.rooms import rooms  # avoids an import cycle
    from app.modules.contracts.service import ContractService

    room = rooms.get(row.id)
    if room is not None and room.org_id == user.org_id:
        return room.version if await room.type_edit(user, kind, target, new_text) else None
    edited = apply_edit(richdoc.doc_of(row.content_doc, row.content), kind, target, new_text)  # type: ignore[arg-type]
    if edited is None:
        return None
    async with engine.begin() as conn:
        saved = await ContractService(ContractRepository(conn)).save_live_change(user, row.id, edited, [], [])
    if saved is None:
        return None
    new_row, can_analyse = saved
    if can_analyse:
        try:
            async with engine.begin() as conn:
                await ContractService(ContractRepository(conn)).start_analysis(user, row.id)
        except Exception:  # noqa: BLE001 — the edit is saved; the analysis can be re-run from the page
            log.exception("couldn't start the analysis after an assistant edit to %s", row.id)
    return new_row.version


async def session_proposals(conn: AsyncConnection, session_id: UUID) -> list[dict[str, Any]]:
    return [to_out(p) for p in await ProposalRepository(conn).for_session(session_id)]
