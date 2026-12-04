from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Depends

from app.api.dependencies import CurrentUser, DbConn, Owner
from app.modules.organizations.emails import send_invite_emails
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
async def invite(data: InviteIn, user: Owner, service: Service, background: BackgroundTasks) -> InviteOut:
    """Records the invites, then emails each person invited or added (after the response: mail is slow and
    may be down, and never fails the invite)."""
    out = await service.invite(user, data)
    background.add_task(send_invite_emails, user, data.role, out.results)
    return out
