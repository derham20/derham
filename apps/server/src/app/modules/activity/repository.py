from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncConnection

from app.generated.db.activity import AsyncQuerier, InsertActivityParams


class ActivityRepository:
    def __init__(self, conn: AsyncConnection):
        self.q = AsyncQuerier(conn)

    async def lock_chain(self, org_id: UUID) -> None:
        await self.q.lock_activity_chain(org_id=str(org_id))

    async def last_hash(self, org_id: UUID) -> str | None:
        return await self.q.get_last_activity_hash(org_id=org_id)

    async def insert(self, params: InsertActivityParams) -> None:
        await self.q.insert_activity(params)

