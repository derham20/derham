import json
from typing import Annotated

from fastapi import APIRouter, Query

from app.api.dependencies import DbConn, Member
from app.modules.activity.repository import ActivityRepository
from app.modules.activity.schemas import ContractChangeOut, ContractChangesPage, Person

router = APIRouter(prefix="/activity", tags=["activity"])


@router.get("/changes")
async def contract_changes(
    user: Member,
    conn: DbConn,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    before: Annotated[int | None, Query(description="Only changes older than this id (a page's next_before)")] = None,
) -> ContractChangesPage:
    """The organisation's recent changes to contract text, newest first: the home feed."""
    rows = await ActivityRepository(conn).contract_changes(user.org_id, before, limit + 1)
    items = [
        ContractChangeOut(
            id=r.id, kind="edited" if r.action_type == "contract.edited" else "saved",
            contract_id=str(r.contract_id), contract_name=r.contract_name, version=r.version,
            lines_added=r.lines_added, lines_removed=r.lines_removed,
            sections=json.loads(r.metadata).get("sections", []),
            author=Person(id=str(r.author_id), full_name=r.author_name or "", email=r.author_email or "")
            if r.author_id else None,
            co_authors=[Person(id=str(p["id"]), full_name=p["full_name"], email=p["email"])
                        for p in json.loads(r.co_authors)],
            created_at=r.created_at,
        )
        for r in rows[:limit]
    ]
    return ContractChangesPage(items=items, next_before=items[-1].id if len(rows) > limit else None)
