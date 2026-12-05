import json
from datetime import UTC, date, datetime, timedelta
from typing import Annotated, Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, Query

from app.api.dependencies import DbConn, Member, OrgUser
from app.core.errors import AppError
from app.modules.activity.repository import ActivityRepository
from app.modules.contracts.access import viewer_of
from app.modules.activity.schemas import (
    ActivityItemOut,
    ContractChangeOut,
    ContractChangesPage,
    ContributionsOut,
    DayCount,
    Person,
)

router = APIRouter(prefix="/activity", tags=["activity"])


Scope = Annotated[Literal["mine", "team"], Query(description="team: everyone in the organisation (owners only)")]
TimeZone = Annotated[str, Query(max_length=64, description="The viewer's IANA time zone, e.g. Africa/Algiers")]


def _who(user: OrgUser, scope: str, tz: str):
    """Whose activity the viewer may see (None: everyone's), and their time zone. Owners see the whole organisation;
    everyone else sees their own."""
    if scope == "team" and user.role != "owner":
        raise AppError(403, "Only owners can see everyone's activity")
    try:
        ZoneInfo(tz)
    except (ZoneInfoNotFoundError, ValueError) as exc:
        raise AppError(422, f"Unknown time zone: {tz}") from exc
    return (None if scope == "team" else user.id), tz


@router.get("/contributions")
async def contributions(user: Member, conn: DbConn, scope: Scope = "mine", tz: TimeZone = "UTC") -> ContributionsOut:
    """Actions per day over the last year (the home page's activity grid)."""
    actor, tz = _who(user, scope, tz)
    since = datetime.now(UTC) - timedelta(days=372)
    rows = await ActivityRepository(conn).activity_by_day(user.org_id, actor, tz, since)
    return ContributionsOut(scope=scope, days=[DayCount(date=r.day, count=r.actions) for r in rows],
                            total=sum(r.actions for r in rows))


@router.get("/day")
async def activity_on_day(user: Member, conn: DbConn, day: Annotated[date, Query(alias="date")],
                          scope: Scope = "mine", tz: TimeZone = "UTC") -> list[ActivityItemOut]:
    """What was done on one day, newest first: who did what, and on which contract."""
    actor, tz = _who(user, scope, tz)
    return [
        ActivityItemOut(
            id=r.id, action_type=r.action_type, target_type=r.target_type, target_id=r.target_id,
            actor=Person(id=str(r.actor_id), full_name=r.actor_name, email=r.actor_email),
            contract_name=r.contract_name, metadata=json.loads(r.metadata or "{}"), created_at=r.created_at,
        )
        for r in await ActivityRepository(conn).activity_on_day(user.org_id, actor, tz, day)
    ]


@router.get("/changes")
async def contract_changes(
    user: Member,
    conn: DbConn,
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    before: Annotated[int | None, Query(description="Only changes older than this id (a page's next_before)")] = None,
) -> ContractChangesPage:
    """The organisation's recent changes to contract text, newest first: the home feed. Only contracts the user
    may open (FR-ACC-01)."""
    rows = await ActivityRepository(conn).contract_changes(user.org_id, before, limit + 1, viewer_of(user))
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
