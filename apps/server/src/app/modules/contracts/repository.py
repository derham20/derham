from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncConnection

import json
from typing import Any

from app.generated.db import contracts, models, policies
from app.generated.db.contracts import (
    CreateContractParams,
    InsertContractVersionParams,
    ListContractsParams,
    SaveComplianceParams,
    UpdateContractClausesParams,
    UpdateContractFieldsParams,
    UpdateContractStatusParams,
)


class ContractRepository:
    def __init__(self, conn: AsyncConnection):
        self.conn = conn
        self.q = contracts.AsyncQuerier(conn)
        self.policies = policies.AsyncQuerier(conn)

    async def create(self, params: CreateContractParams) -> models.Contract | None:
        return await self.q.create_contract(params)

    async def get(self, contract_id: UUID, org_id: UUID) -> models.Contract | None:
        return await self.q.get_contract(id=contract_id, org_id=org_id)

    async def list_contracts(self, params: ListContractsParams) -> list[models.Contract]:
        return [row async for row in self.q.list_contracts(params)]

    async def delete(self, contract_id: UUID, org_id: UUID) -> int:
        return await self.q.delete_contract(id=contract_id, org_id=org_id)

    async def add_version(self, params: InsertContractVersionParams) -> None:
        await self.q.insert_contract_version(params)

    async def stats(self, org_id: UUID, user_id: UUID) -> contracts.GetContractStatsRow | None:
        return await self.q.get_contract_stats(org_id=org_id, user_id=user_id)

    async def set_stages(
        self, contract_id: UUID, *, extraction: dict | None = None, compliance: dict | None = None, status: str | None = None
    ) -> None:
        await self.q.set_contract_stages(
            id=contract_id,
            extraction=json.dumps(extraction) if extraction else None,
            compliance=json.dumps(compliance) if compliance else None,
            status=status,
        )

    async def save_extraction(self, contract_id: UUID, content: str, clauses: list[dict[str, Any]], extraction: dict) -> None:
        await self.q.save_extraction(
            id=contract_id, content=content, clauses=json.dumps(clauses), extraction=json.dumps(extraction)
        )

    async def save_compliance(self, contract_id: UUID, result: dict[str, Any], compliance: dict) -> None:
        await self.q.save_compliance(
            SaveComplianceParams(
                id=contract_id,
                findings=json.dumps(result["findings"]),
                metrics=json.dumps(result["metrics"]),
                compliance_score=result["compliance_score"],
                executive_summary=result["executive_summary"],
                recommendation=result["recommendation"],
                compliance=json.dumps(compliance),
            )
        )

    async def add_file(self, contract_id: UUID, file_name: str, content_type: str, data: bytes) -> None:
        await self.q.insert_contract_file(
            contract_id=contract_id, file_name=file_name, content_type=content_type, data=memoryview(data)
        )

    async def get_file(self, contract_id: UUID) -> models.ContractFile | None:
        return await self.q.get_contract_file(contract_id=contract_id)

    async def policies_for_compliance(self, org_id: UUID, policy_ids: list[UUID] | None) -> list[models.Policy]:
        """Selected policies, else the org's active ones, else the active Algerian seed policies."""
        if policy_ids:
            return [p async for p in self.policies.get_policies_for_compliance(ids=policy_ids, org_id=org_id)]
        own = [p async for p in self.policies.list_active_org_policies(org_id=org_id)]
        return own or [p async for p in self.policies.list_active_seed_policies()]

    async def update_fields(self, params: UpdateContractFieldsParams) -> models.Contract | None:
        return await self.q.update_contract_fields(params)

    async def update_clauses(self, params: UpdateContractClausesParams) -> models.Contract | None:
        return await self.q.update_contract_clauses(params)

    async def update_status(self, params: UpdateContractStatusParams) -> models.Contract | None:
        return await self.q.update_contract_status(params)

    async def versions(self, contract_id: UUID, limit: int, offset: int) -> list[models.ContractVersion]:
        return [v async for v in self.q.list_contract_versions(contract_id=contract_id, limit=limit, offset=offset)]
