from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncConnection

from app.generated.db import contracts, models
from app.generated.db.contracts import CreateContractParams, InsertContractVersionParams, ListContractsParams


class ContractRepository:
    def __init__(self, conn: AsyncConnection):
        self.conn = conn
        self.q = contracts.AsyncQuerier(conn)

    async def create(self, params: CreateContractParams) -> models.Contract | None:
        return await self.q.create_contract(params)

    async def get(self, contract_id: UUID, org_id: UUID) -> models.Contract | None:
        return await self.q.get_contract(id=contract_id, org_id=org_id)

    async def list(self, params: ListContractsParams) -> list[models.Contract]:
        return [row async for row in self.q.list_contracts(params)]

    async def delete(self, contract_id: UUID, org_id: UUID) -> int:
        return await self.q.delete_contract(id=contract_id, org_id=org_id)

    async def add_version(self, params: InsertContractVersionParams) -> None:
        await self.q.insert_contract_version(params)

    async def stats(self, org_id: UUID, user_id: UUID) -> contracts.GetContractStatsRow | None:
        return await self.q.get_contract_stats(org_id=org_id, user_id=user_id)
