import json
from typing import Any
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncConnection

from app.generated.db import models
from app.generated.db.policies import AsyncQuerier, CreatePolicyParams, ListPoliciesParams, UpdatePolicyParams


def _json(value: list[dict[str, Any]] | None) -> str | None:
    return None if value is None else json.dumps(value, ensure_ascii=False)


class PolicyRepository:
    def __init__(self, conn: AsyncConnection):
        self.conn = conn
        self.q = AsyncQuerier(conn)

    async def list_policies(self, org_id: UUID, *, country: str | None, policy_type: str | None, status: str | None,
                   created_by: str | None, q: str | None, limit: int) -> list[models.Policy]:
        return [r async for r in self.q.list_policies(ListPoliciesParams(
            org_id=org_id, country=country, policy_type=policy_type, status=status, created_by=created_by, q=q,
            max_rows=limit))]

    async def get(self, org_id: UUID, policy_id: UUID) -> models.Policy | None:
        return await self.q.get_visible_policy(id=policy_id, org_id=org_id)

    async def countries(self, org_id: UUID) -> list[str]:
        return [r async for r in self.q.list_policy_countries(org_id=org_id)]

    async def policy_types(self, org_id: UUID) -> list[str]:
        return [r async for r in self.q.list_policy_types(org_id=org_id)]

    async def names(self, org_id: UUID) -> list[str]:
        return [r async for r in self.q.list_org_policy_names(org_id=org_id)]

    async def create(self, org_id: UUID, created_by: str, *, name: str, country: str, policy_type: str,
                     description: str | None, status: str, clauses: list[dict[str, Any]],
                     source_policy_id: UUID | None = None) -> models.Policy | None:
        return await self.q.create_policy(CreatePolicyParams(
            org_id=org_id, created_by=created_by, name=name, country=country, policy_type=policy_type,
            description=description, status=status, clauses=_json(clauses), source_policy_id=source_policy_id))

    async def update(self, org_id: UUID, policy_id: UUID, *, name: str | None, description: str | None,
                     clauses: list[dict[str, Any]] | None, status: str | None) -> models.Policy | None:
        return await self.q.update_policy(UpdatePolicyParams(
            name=name, description=description, clauses=_json(clauses), status=status, id=policy_id, org_id=org_id))

    async def delete(self, org_id: UUID, policy_id: UUID) -> int:
        return await self.q.soft_delete_policy(id=policy_id, org_id=org_id)
