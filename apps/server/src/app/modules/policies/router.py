from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Body, Depends, Query

from app.api.dependencies import DbConn, Member
from app.core.errors import AppError
from app.modules.contracts.schemas import JobStarted
from app.modules.jobs.store import create_job, spawn
from app.modules.policies.discovery import is_algeria, run_discovery
from app.modules.policies.repository import PolicyRepository
from app.modules.policies.schemas import (
    BulkCreateResult,
    DeletedOut,
    DiscoveredPolicy,
    DiscoverIn,
    PolicyCreate,
    PolicyFacets,
    PolicyImport,
    PolicyOut,
    PolicyStatus,
    PolicyUpdate,
)
from app.modules.policies.service import PolicyService
from app.core.ratelimit import AI_ANALYSIS, limited

router = APIRouter(tags=["policies"])


def get_policy_service(conn: DbConn) -> PolicyService:
    return PolicyService(PolicyRepository(conn))


Service = Annotated[PolicyService, Depends(get_policy_service)]
Text = Annotated[str | None, Query(max_length=200)]


@router.get("/policies")
async def list_policies(user: Member, service: Service, country: Text = None, policy_type: Text = None,
                        q: Text = None, status: PolicyStatus | None = None,
                        created_by: Text = None) -> list[PolicyOut]:
    """The org's own policies and the shared library. `created_by` (an email) narrows to one person's library."""
    return await service.list_policies(user, country=country, policy_type=policy_type, status=status,
                              created_by=created_by, q=q)


@router.get("/policies/facets")
async def policy_facets(user: Member, service: Service) -> PolicyFacets:
    return await service.facets(user)


@router.post("/policies/import", status_code=201)
async def import_policy(data: PolicyImport, user: Member, service: Service) -> PolicyOut:
    return await service.import_policy(user, data)


@router.post("/policies/bulk", status_code=201)
async def bulk_create_policies(data: Annotated[list[DiscoveredPolicy], Body(max_length=50)], user: Member,
                               service: Service) -> BulkCreateResult:
    return await service.bulk_create(user, data)


@router.get("/policies/{policy_id}")
async def get_policy(policy_id: UUID, user: Member, service: Service) -> PolicyOut:
    return await service.get(user, policy_id)


@router.post("/policies", status_code=201)
async def create_policy(data: PolicyCreate, user: Member, service: Service) -> PolicyOut:
    return await service.create(user, data)


@router.patch("/policies/{policy_id}")
async def update_policy(policy_id: UUID, data: PolicyUpdate, user: Member, service: Service) -> PolicyOut:
    return await service.update(user, policy_id, data)


@router.delete("/policies/{policy_id}")
async def delete_policy(policy_id: UUID, user: Member, service: Service) -> DeletedOut:
    await service.delete(user, policy_id)
    return DeletedOut(detail="deleted")


@router.post("/templates/discover", status_code=202, dependencies=[Depends(limited(AI_ANALYSIS))])
async def discover_policies(data: DiscoverIn, user: Member) -> JobStarted:
    """FR-POL-05: a job; its result is {candidates, sources}, streamed at /jobs/{job_id}/stream."""
    if not is_algeria(data.country):
        raise AppError(422, "Discovery covers Algerian law for now: choose Algeria as the country")
    job_id = await create_job(user.org_id, "discover_policies", user_id=user.id)
    assert job_id is not None
    org_id, country, policy_type = user.org_id, data.country, data.policy_type
    spawn(job_id, lambda: run_discovery(job_id, org_id, country, policy_type))
    return JobStarted(job_id=job_id)
