from typing import Annotated

from fastapi import APIRouter, Depends

from app.api.dependencies import Admin, CurrentUser, DbConn
from app.modules.organizations.repository import OrganizationRepository
from app.modules.organizations.schemas import InviteIn, InviteOut, OrganizationCreate, OrganizationOut
from app.modules.organizations.service import OrganizationService

router = APIRouter(prefix="/organizations", tags=["organizations"])


def get_org_service(conn: DbConn) -> OrganizationService:
    return OrganizationService(OrganizationRepository(conn))


Service = Annotated[OrganizationService, Depends(get_org_service)]


@router.get("/me")
async def get_my_org(user: CurrentUser, service: Service) -> OrganizationOut:
    return service.get_my_org(user)


@router.post("", status_code=201)
async def create_org(data: OrganizationCreate, user: CurrentUser, service: Service) -> OrganizationOut:
    return await service.create_org(user, data.name)


@router.post("/invites")
async def invite(data: InviteIn, user: Admin, service: Service) -> InviteOut:
    return await service.invite(user, data)
