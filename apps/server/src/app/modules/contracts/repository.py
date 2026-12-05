import dataclasses
import json
from typing import Any, TypeVar
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncConnection

from app.core.crypto import OrgKeys, org_keys

from app.generated.db import assignments, contracts, models, policies
from app.modules.contracts.doctypes import applies
from app.generated.db.contracts import (
    CreateContractParams,
    InsertContractFileParams,
    InsertContractVersionParams,
    SaveExtractionParams,
    ListContractsParams,
    SaveComplianceParams,
    UpdateContractClausesParams,
    UpdateContractFieldsParams,
    UpdateContractStatusParams,
)


# Encryption at rest (core/crypto.py): these columns hold the contract's words and what was read from them. Sealed
# here on the way in, opened on the way out: nothing else reads them from the database.
TEXT = ("content", "executive_summary", "recommendation")
JSON = ("content_doc", "clauses", "findings", "metrics", "profile", "analysis_cache")
VERSION_TEXT = ("content",)
VERSION_JSON = ("content_doc",)
R = TypeVar("R")


def _review(keys: OrgKeys, review: Any, seal: bool) -> Any:
    """A review stays readable JSON (access rules use its reviewer_id); its notes are sealed."""
    data = json.loads(review) if isinstance(review, str) else review
    if not isinstance(data, dict):
        return review
    do = keys.seal if seal else keys.open
    data = {**data, "note": do(data.get("note"), "contracts.review.note"),
            "clause_requests": [{**r, "note": do(r.get("note"), "contracts.review.request")}
                                for r in data.get("clause_requests") or []]}
    return json.dumps(data, ensure_ascii=False) if isinstance(review, str) else data


def open_row(keys: OrgKeys, row: R, table: str = "contracts") -> R:
    """A row as read, its sealed columns opened."""
    text, js = (TEXT, JSON) if table == "contracts" else (VERSION_TEXT, VERSION_JSON)
    changes: dict[str, Any] = {}
    for f in text:
        if hasattr(row, f):
            changes[f] = keys.open(getattr(row, f), f"{table}.{f}")
    for f in js:
        if hasattr(row, f):
            changes[f] = keys.open_json(getattr(row, f), f"{table}.{f}")
    if table == "contracts" and getattr(row, "review", None):
        changes["review"] = _review(keys, row.review, seal=False)
    return dataclasses.replace(row, **changes)  # type: ignore[type-var]


def seal_params(keys: OrgKeys, params: R, table: str = "contracts") -> R:
    """Write parameters with the sealed columns sealed (the others as they are)."""
    text, js = (TEXT, JSON) if table == "contracts" else (VERSION_TEXT, VERSION_JSON)
    changes: dict[str, Any] = {}
    for f in text:
        if hasattr(params, f) and getattr(params, f) is not None:
            changes[f] = keys.seal(getattr(params, f), f"{table}.{f}")
    for f in js:
        if hasattr(params, f) and getattr(params, f) is not None:
            changes[f] = keys.seal_json(getattr(params, f), f"{table}.{f}")
    if table == "contracts" and getattr(params, "review", None):
        changes["review"] = _review(keys, params.review, seal=True)
    return dataclasses.replace(params, **changes)  # type: ignore[type-var]


class ContractRepository:
    def __init__(self, conn: AsyncConnection):
        self.conn = conn
        self.q = contracts.AsyncQuerier(conn)
        self.policies = policies.AsyncQuerier(conn)
        self.access = assignments.AsyncQuerier(conn)

    @staticmethod
    async def _open(row: R | None) -> R | None:
        return open_row(await org_keys(row.org_id), row) if row is not None else None  # type: ignore[attr-defined]

    async def create(self, params: CreateContractParams) -> models.Contract | None:
        keys = await org_keys(params.org_id)
        return await self._open(await self.q.create_contract(seal_params(keys, params)))

    async def get(self, contract_id: UUID, org_id: UUID) -> models.Contract | None:
        """Any contract of the organisation, whoever asks: for the system's own work (jobs, saves). What a person
        opens goes through get_for."""
        return await self._open(await self.q.get_contract(id=contract_id, org_id=org_id))

    async def get_for(self, contract_id: UUID, org_id: UUID, viewer_id: UUID | None) -> models.Contract | None:
        """The contract if this viewer may open it (FR-ACC-01; viewer_id from access.viewer_of)."""
        return await self._open(await self.access.get_contract_for(id=contract_id, org_id=org_id, viewer_id=viewer_id))

    async def assignees(self, contract_ids: list[UUID]) -> list[assignments.ListAssigneesRow]:
        if not contract_ids:
            return []
        return [r async for r in self.access.list_assignees(contract_ids=contract_ids)]

    async def assign(self, contract_id: UUID, user_id: UUID, assigned_by: UUID) -> bool:
        return await self.access.assign_contract(contract_id=contract_id, user_id=user_id, assigned_by=assigned_by) > 0

    async def unassign(self, contract_id: UUID, user_id: UUID) -> bool:
        return await self.access.unassign_contract(contract_id=contract_id, user_id=user_id) > 0

    async def unassign_everywhere(self, org_id: UUID, user_id: UUID) -> int:
        return await self.access.unassign_member_everywhere(org_id=org_id, user_id=user_id)

    async def list_contracts(self, params: ListContractsParams) -> list[models.Contract]:
        keys = await org_keys(params.org_id)
        return [open_row(keys, row) async for row in self.q.list_contracts(params)]

    async def delete(self, contract_id: UUID, org_id: UUID) -> int:
        return await self.q.delete_contract(id=contract_id, org_id=org_id)

    async def add_version(self, org_id: UUID, params: InsertContractVersionParams) -> None:
        await self.q.insert_contract_version(seal_params(await org_keys(org_id), params, "contract_versions"))

    async def stats(self, org_id: UUID, user_id: UUID, viewer_id: UUID | None) -> contracts.GetContractStatsRow | None:
        return await self.q.get_contract_stats(org_id=org_id, user_id=user_id, viewer_id=viewer_id)

    async def set_stages(
        self, contract_id: UUID, *, extraction: dict | None = None, compliance: dict | None = None, status: str | None = None
    ) -> None:
        await self.q.set_contract_stages(
            id=contract_id,
            extraction=json.dumps(extraction) if extraction else None,
            compliance=json.dumps(compliance) if compliance else None,
            status=status,
        )

    async def save_extraction(self, org_id: UUID, contract_id: UUID, content: str, clauses: list[dict[str, Any]],
                              extraction: dict, content_doc: dict[str, Any] | None = None) -> None:
        await self.q.save_extraction(seal_params(await org_keys(org_id), SaveExtractionParams(
            id=contract_id, content=content, content_doc=json.dumps(content_doc) if content_doc else None,
            clauses=json.dumps(clauses), extraction=json.dumps(extraction),
        )))

    async def save_compliance(self, org_id: UUID, contract_id: UUID, result: dict[str, Any], compliance: dict,
                              cache: dict[str, Any] | None = None) -> None:
        await self.q.save_compliance(seal_params(
            await org_keys(org_id),
            SaveComplianceParams(
                id=contract_id,
                analysis_cache=json.dumps(cache, ensure_ascii=False) if cache is not None else None,
                findings=json.dumps(result["findings"]),
                metrics=json.dumps(result["metrics"]),
                compliance_score=result["compliance_score"],
                executive_summary=result["executive_summary"],
                recommendation=result["recommendation"],
                compliance=json.dumps(compliance),
            ),
        ))

    async def add_file(self, params: InsertContractFileParams) -> None:
        await self.q.insert_contract_file(params)

    async def get_file(self, contract_id: UUID) -> models.ContractFile | None:
        return await self.q.get_contract_file(contract_id=contract_id)

    async def policies_for_compliance(self, org_id: UUID, policy_ids: list[UUID] | None,
                                      document_type: str | None = None) -> list[models.Policy]:
        """Selected policies (as chosen), else the org's active ones, else the active Algerian seed policies: of
        these, those that concern this kind of document (doctypes.applies)."""
        if policy_ids:
            return [p async for p in self.policies.get_policies_for_compliance(ids=policy_ids, org_id=org_id)]
        own = [p async for p in self.policies.list_active_org_policies(org_id=org_id)]
        candidates = own or [p async for p in self.policies.list_active_seed_policies()]
        return [p for p in candidates if applies(p.policy_type, document_type)]

    async def set_document_type(self, org_id: UUID, contract_id: UUID, document_type: str, category: str | None,
                                profile: dict[str, Any]) -> None:
        keys = await org_keys(org_id)
        await self.q.set_document_type(id=contract_id, document_type=document_type, category=category,
                                       profile=keys.seal_json(json.dumps(profile, ensure_ascii=False),
                                                              "contracts.profile"))

    async def choose_document_type(self, contract_id: UUID, org_id: UUID, document_type: str) -> models.Contract | None:
        return await self._open(await self.q.choose_document_type(id=contract_id, org_id=org_id,
                                                                  document_type=document_type))

    async def kept_texts(self, org_id: UUID, contract_id: UUID) -> list[contracts.ListKeptVersionTextsRow]:
        keys = await org_keys(org_id)
        return [open_row(keys, v, "contract_versions")
                async for v in self.q.list_kept_version_texts(contract_id=contract_id)]

    async def version(self, org_id: UUID, contract_id: UUID, version: int) -> models.ContractVersion | None:
        row = await self.q.get_contract_version(contract_id=contract_id, version=version)
        return open_row(await org_keys(org_id), row, "contract_versions") if row else None

    async def update_fields(self, params: UpdateContractFieldsParams) -> models.Contract | None:
        keys = await org_keys(params.org_id)
        return await self._open(await self.q.update_contract_fields(seal_params(keys, params)))

    async def update_clauses(self, params: UpdateContractClausesParams) -> models.Contract | None:
        keys = await org_keys(params.org_id)
        return await self._open(await self.q.update_contract_clauses(seal_params(keys, params)))

    async def update_status(self, params: UpdateContractStatusParams) -> models.Contract | None:
        keys = await org_keys(params.org_id)
        return await self._open(await self.q.update_contract_status(seal_params(keys, params)))

    async def versions(self, contract_id: UUID, limit: int, offset: int) -> list[contracts.ListContractVersionsRow]:
        return [v async for v in self.q.list_contract_versions(contract_id=contract_id, limit=limit, offset=offset)]
