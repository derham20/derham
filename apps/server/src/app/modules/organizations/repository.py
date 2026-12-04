from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncConnection

from app.generated.db import models, organizations, users


class OrganizationRepository:
    def __init__(self, conn: AsyncConnection):
        self.conn = conn
        self.q = organizations.AsyncQuerier(conn)
        self.users = users.AsyncQuerier(conn)

    async def create_org(self, name: str) -> models.Organization | None:
        return await self.q.create_organization(name=name)

    async def get_org(self, org_id: UUID) -> models.Organization | None:
        return await self.q.get_organization(id=org_id)

    async def set_avatar(self, org_id: UUID, key: str | None) -> None:
        await self.q.set_organization_avatar(id=org_id, avatar_key=key)

    async def add_member(self, user_id: UUID, org_id: UUID, role: str) -> None:
        await self.q.create_membership(user_id=user_id, org_id=org_id, role=role)

    async def get_membership(self, user_id: UUID) -> organizations.GetMembershipRow | None:
        return await self.q.get_membership(user_id=user_id)

    async def get_user_by_email(self, email: str) -> models.User | None:
        return await self.users.get_user_by_email(email=email)

    async def get_pending_invite(self, org_id: UUID, email: str) -> models.Invite | None:
        return await self.q.get_pending_invite(org_id=org_id, email=email)

    async def first_pending_invite(self, email: str) -> models.Invite | None:
        return await self.q.get_first_pending_invite_by_email(email=email)

    async def create_invite(self, org_id: UUID, email: str, role: str, invited_by: UUID) -> models.Invite | None:
        return await self.q.create_invite(org_id=org_id, email=email, role=role, invited_by=invited_by)

    async def accept_invite(self, invite_id: UUID) -> None:
        await self.q.accept_invite(id=invite_id)

    async def list_members(self, org_id: UUID) -> list[organizations.ListMembersRow]:
        return [m async for m in self.q.list_members(org_id=org_id)]

    async def count_owners(self, org_id: UUID) -> int:
        return await self.q.count_owners(org_id=org_id) or 0

    async def update_member_role(self, user_id: UUID, org_id: UUID, role: str) -> None:
        await self.q.update_member_role(user_id=user_id, org_id=org_id, role=role)

    async def remove_member(self, user_id: UUID, org_id: UUID) -> None:
        await self.q.delete_membership(user_id=user_id, org_id=org_id)

    async def list_pending_invites(self, org_id: UUID) -> list[organizations.ListPendingInvitesRow]:
        return [i async for i in self.q.list_pending_invites(org_id=org_id)]

    async def cancel_invite(self, invite_id: UUID, org_id: UUID) -> models.Invite | None:
        return await self.q.delete_pending_invite(id=invite_id, org_id=org_id)
