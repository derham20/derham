"""FR-NOT-01: who gets told what. A notification is saved and announced in the caller's transaction, so it reaches
the live sockets (hub.py) only if what it describes was committed."""

import json
import logging
from dataclasses import dataclass
from typing import Any, Literal
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncConnection

from app.core.database import engine
from app.generated.db import models
from app.modules.notifications.repository import NotificationRepository

log = logging.getLogger(__name__)

Preference = Literal["contract_updates", "policy_changes", "approval_requests"]
MAX_BODY = 500  # pg_notify payloads stop at 8000 bytes; a notification is one sentence anyway
ROLE_LABELS = {"owner": "Owner", "legal": "Legal", "member": "Member"}


@dataclass
class Note:
    user_id: UUID
    type: str
    body: str
    link: str | None = None
    # The setting that can turn it off; None: always sent (it is about the user's own access).
    preference: Preference | None = None


def to_out(n: models.Notification) -> dict[str, Any]:
    return {"id": str(n.id), "type": n.type, "body": n.body, "link": n.link, "read": n.read_at is not None,
            "created_at": n.created_at.isoformat()}


async def notify(conn: AsyncConnection, notes: list[Note]) -> int:
    """Saves the notes their users want, and announces each one. Returns how many were saved."""
    repo = NotificationRepository(conn)
    saved = 0
    for note in notes:
        if note.preference and not getattr(await repo.preferences(note.user_id), note.preference):
            continue
        body = note.body if len(note.body) <= MAX_BODY else note.body[: MAX_BODY - 1] + "…"
        row = await repo.create(note.user_id, note.type, body, note.link)
        await repo.announce(json.dumps({"user_id": str(note.user_id), "notification": to_out(row)}))
        saved += 1
    return saved


async def notify_now(notes: list[Note]) -> None:
    """For work outside a request (background jobs): its own transaction. Never raises: a notification
    must not break the work it reports on."""
    try:
        async with engine.begin() as conn:
            await notify(conn, notes)
    except Exception:  # noqa: BLE001
        log.exception("couldn't send %d notification(s)", len(notes))


async def members_except(conn: AsyncConnection, org_id: UUID, actor_id: UUID, *, owners_only: bool = False,
                         roles: set[str] | None = None) -> list[UUID]:
    """The organisation's members but `actor_id`: only owners (`owners_only`), or only these `roles`."""
    from app.modules.organizations.repository import OrganizationRepository  # avoids an import cycle

    wanted = {"owner"} if owners_only else roles
    return [m.user_id for m in await OrganizationRepository(conn).list_members(org_id)
            if m.user_id != actor_id and (wanted is None or m.role in wanted)]


async def job_finished(job: dict[str, Any]) -> None:
    """Tells whoever started a background job how it ended (called once, when it turns completed or failed).
    Never raises: the job's own outcome must not depend on its notification."""
    if not job.get("user_id"):
        return
    try:
        await _job_finished(job)
    except Exception:  # noqa: BLE001
        log.exception("couldn't notify the end of job %s", job.get("job_id"))


async def _job_finished(job: dict[str, Any]) -> None:
    user_id, ok, kind = UUID(job["user_id"]), job["status"] == "completed", job["job_type"]
    error = (job.get("error") or "").rstrip(".")
    if kind == "discover_policies":
        body = (f"Policy discovery finished: {job.get('stage_message') or 'the candidates are ready'}." if ok
                else f"Policy discovery stopped: {error or 'no reason given'}.")
        return await notify_now([Note(user_id, f"policy.discovery_{'done' if ok else 'failed'}", body, "/policies",
                                      "policy_changes")])

    name, link = "your contract", None
    if job.get("contract_id"):
        from app.modules.contracts.repository import ContractRepository  # avoids an import cycle

        async with engine.connect() as conn:
            row = await ContractRepository(conn).get(UUID(job["contract_id"]), UUID(job["org_id"]))
        if row is not None:
            name, link = row.file_name, f"/contracts/{row.id}"
    result = job.get("result") or {}
    if kind == "compliance_check":
        score = result.get("compliance_score")
        body = (f"Compliance check finished for {name}" + (f": {round(score)}/100." if score is not None else ".")
                if ok else f"The compliance check stopped for {name}: {error or 'no reason given'}.")
        type_ = "contract.checked" if ok else "contract.check_failed"
    else:
        clauses = len(result.get("clauses") or [])
        body = (f"{name} is read: {clauses} clause{'' if clauses == 1 else 's'} found." if ok
                else f"Reading {name} stopped: {error or 'no reason given'}.")
        type_ = "contract.extracted" if ok else "contract.extraction_failed"
    await notify_now([Note(user_id, type_, body, link, "contract_updates")])
