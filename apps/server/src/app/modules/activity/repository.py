from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncConnection

from datetime import date, datetime

from app.generated.db.activity import (
    AsyncQuerier,
    CountActivityByDayRow,
    InsertActivityParams,
    ListActivityOnDayRow,
    ListContractChangesRow,
)


class ActivityRepository:
    def __init__(self, conn: AsyncConnection):
        self.q = AsyncQuerier(conn)

    async def lock_chain(self, org_id: UUID) -> None:
        await self.q.lock_activity_chain(org_id=str(org_id))

    async def last_hash(self, org_id: UUID) -> str | None:
        return await self.q.get_last_activity_hash(org_id=org_id)

    async def insert(self, params: InsertActivityParams) -> None:
        await self.q.insert_activity(params)

    async def activity_by_day(self, org_id: UUID, actor_id: UUID | None, tz: str,
                              since: datetime) -> list[CountActivityByDayRow]:
        return [r async for r in self.q.count_activity_by_day(tz=tz, org_id=org_id, actor_id=actor_id, since=since)]

    async def activity_on_day(self, org_id: UUID, actor_id: UUID | None, tz: str,
                              day: date) -> list[ListActivityOnDayRow]:
        return [r async for r in self.q.list_activity_on_day(org_id=org_id, actor_id=actor_id, tz=tz, day=day)]

    async def contract_changes(self, org_id: UUID, before_id: int | None, limit: int,
                               viewer_id: UUID | None) -> list[ListContractChangesRow]:
        """viewer_id: only the contracts that person may open (None: an owner, all of them)."""
        return [r async for r in self.q.list_contract_changes(
            org_id=org_id, before_id=before_id, viewer_id=viewer_id, max_rows=limit)]

