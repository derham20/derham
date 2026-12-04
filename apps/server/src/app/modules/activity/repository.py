from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncConnection

from app.generated.db.activity import AsyncQuerier, InsertActivityParams, ListContractChangesRow


class ActivityRepository:
    def __init__(self, conn: AsyncConnection):
        self.q = AsyncQuerier(conn)

    async def lock_chain(self, org_id: UUID) -> None:
        await self.q.lock_activity_chain(org_id=str(org_id))

    async def last_hash(self, org_id: UUID) -> str | None:
        return await self.q.get_last_activity_hash(org_id=org_id)

    async def insert(self, params: InsertActivityParams) -> None:
        await self.q.insert_activity(params)

    async def contract_changes(self, org_id: UUID, before_id: int | None, limit: int) -> list[ListContractChangesRow]:
        return [r async for r in self.q.list_contract_changes(org_id=org_id, before_id=before_id, max_rows=limit)]

