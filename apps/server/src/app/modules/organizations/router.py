from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends

from app.api.dependencies import CurrentUser, DbConn, Member, Owner
from app.modules.organizations.emails import send_invite_emails
from app.modules.organizations.repository import OrganizationRepository
from app.modules.organizations.schemas import (
    InviteIn,
    InviteOut,
    MemberOut,
    OrganizationCreate,
    OrganizationOut,
    PendingInviteOut,
    RoleUpdate,
)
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


@router.get("/invites")
async def list_invites(user: Owner, service: Service) -> list[PendingInviteOut]:
    return await service.list_invites(user)


@router.delete("/invites/{invite_id}")
async def cancel_invite(invite_id: UUID, user: Owner, service: Service) -> dict[str, str]:
    await service.cancel_invite(user, invite_id)
    return {"status": "cancelled"}


@router.get("/members")
async def list_members(user: Member, service: Service) -> list[MemberOut]:
    return await service.list_members(user)


@router.patch("/members/{user_id}")
async def change_member_role(user_id: UUID, data: RoleUpdate, user: Owner, service: Service) -> MemberOut:
    return await service.change_role(user, user_id, data.role)


@router.delete("/members/{user_id}")
async def remove_member(user_id: UUID, user: Owner, service: Service) -> dict[str, str]:
    await service.remove_member(user, user_id)
    return {"status": "removed"}
