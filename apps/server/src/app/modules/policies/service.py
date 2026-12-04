from typing import Any
from uuid import UUID

from app.api.dependencies import OrgUser
from app.core.errors import AppError
from app.generated.db import models
from app.modules.contracts.service import from_json
from app.modules.notifications.service import Note, members_except, notify
from app.modules.policies.repository import PolicyRepository
from app.modules.policies.schemas import (
    BulkCreateResult,
    ClauseIn,
    DiscoveredPolicy,
    PolicyCreate,
    PolicyFacets,
    PolicyImport,
    PolicyOut,
    PolicyUpdate,
    clause_dicts,
)

LIST_LIMIT = 200
READ_ONLY = "Shared library policies are read-only: import a copy into your library to change it"


def to_out(row: models.Policy) -> PolicyOut:
    return PolicyOut(
        id=str(row.id), name=row.name, country=row.country, policy_type=row.policy_type,
        description=row.description, version=row.version, clauses=from_json(row.clauses) or [],
        created_by=row.created_by, created_at=row.created_at, updated_at=row.updated_at, status=row.status,
        source_policy_id=str(row.source_policy_id) if row.source_policy_id else None, shared=row.org_id is None,
    )


def _uuid(value: str) -> UUID | None:
    try:
        return UUID(value)
    except ValueError:
        return None


def keep_rules(new: list[ClauseIn], old: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """An edited clause keeps its backend-only `rule` (legal basis, sanction): the editor only sends the
    fields it shows."""
    rules = {c.get("clause_id"): c["rule"] for c in old if isinstance(c, dict) and c.get("rule")}
    out = clause_dicts(new)
    for c in out:
        if c["clause_id"] in rules:
            c["rule"] = rules[c["clause_id"]]
    return out


class PolicyService:
    def __init__(self, repo: PolicyRepository):
        self.repo = repo

    async def list_policies(self, user: OrgUser, *, country: str | None, policy_type: str | None, status: str | None,
                   created_by: str | None, q: str | None) -> list[PolicyOut]:
        rows = await self.repo.list_policies(user.org_id, country=country or None, policy_type=policy_type or None,
                                    status=status, created_by=created_by or None, q=(q or "").strip() or None,
                                    limit=LIST_LIMIT)
        return [to_out(r) for r in rows]

    async def facets(self, user: OrgUser) -> PolicyFacets:
        return PolicyFacets(countries=await self.repo.countries(user.org_id),
                            policy_types=await self.repo.policy_types(user.org_id))

    async def get_row(self, user: OrgUser, policy_id: UUID) -> models.Policy:
        row = await self.repo.get(user.org_id, policy_id)
        if row is None:
            raise AppError(404, "Policy not found")
        return row

    async def get(self, user: OrgUser, policy_id: UUID) -> PolicyOut:
        return to_out(await self.get_row(user, policy_id))

    async def create(self, user: OrgUser, data: PolicyCreate) -> PolicyOut:
        row = await self.repo.create(user.org_id, user.email, name=data.name.strip(), country=data.country.strip(),
                                     policy_type=data.policy_type.strip(), description=data.description,
                                     status=data.status, clauses=clause_dicts(data.clauses))
        assert row is not None
        if row.status == "active":
            await self._announce(user, row)
        return to_out(row)

    async def update(self, user: OrgUser, policy_id: UUID, data: PolicyUpdate) -> PolicyOut:
        current = await self.get_row(user, policy_id)
        if current.org_id is None:
            raise AppError(403, READ_ONLY)
        clauses = None if data.clauses is None else keep_rules(data.clauses, from_json(current.clauses) or [])
        row = await self.repo.update(user.org_id, policy_id, name=data.name.strip() if data.name else None,
                                     description=data.description, clauses=clauses, status=data.status)
        if row is None:
            raise AppError(404, "Policy not found")
        if row.status == "active" and current.status != "active":
            await self._announce(user, row)
        return to_out(row)

    async def _announce(self, user: OrgUser, row: models.Policy) -> None:
        """FR-NOT-01 policy changes: a policy that starts applying tells the rest of the team."""
        others = await members_except(self.repo.conn, user.org_id, user.id)
        await notify(self.repo.conn, [
            Note(m, "policy.published", f"{user.full_name} published the policy {row.name}.", "/policies",
                 "policy_changes") for m in others])

    async def delete(self, user: OrgUser, policy_id: UUID) -> None:
        current = await self.get_row(user, policy_id)
        if current.org_id is None:
            raise AppError(403, READ_ONLY)
        if not await self.repo.delete(user.org_id, policy_id):
            raise AppError(404, "Policy not found")

    async def import_policy(self, user: OrgUser, data: PolicyImport) -> PolicyOut:
        """FR-POL-03: a draft copy in the user's library that remembers where it came from."""
        source_id = _uuid(data.source_policy_id)
        source = await self.repo.get(user.org_id, source_id) if source_id else None
        if source is None:
            raise AppError(404, "Policy not found")
        row = await self.repo.create(user.org_id, user.email, name=data.custom_name.strip(), country=source.country,
                                     policy_type=source.policy_type, description=source.description,
                                     status="draft", clauses=from_json(source.clauses) or [],
                                     source_policy_id=source.id)
        assert row is not None
        return to_out(row)

    async def bulk_create(self, user: OrgUser, items: list[DiscoveredPolicy]) -> BulkCreateResult:
        """FR-POL-05: discovered candidates become drafts; names already in the library are skipped."""
        taken = {n.strip().lower() for n in await self.repo.names(user.org_id)}
        created: list[PolicyOut] = []
        skipped: list[str] = []
        for item in items:
            name = item.name.strip()
            if name.lower() in taken:
                skipped.append(name)
                continue
            taken.add(name.lower())
            source = f"Source: {item.source_title} ({item.source_url})" if item.source_url else ""
            description = "\n\n".join(p for p in (item.description or "", source) if p) or None
            clauses = clause_dicts([ClauseIn(title=c.title, text=c.text) for c in item.clauses])
            row = await self.repo.create(user.org_id, user.email, name=name, country=item.country.strip(),
                                         policy_type=item.policy_type.strip(), description=description,
                                         status="draft", clauses=clauses)
            assert row is not None
            created.append(to_out(row))
        return BulkCreateResult(created=created, skipped=skipped)
