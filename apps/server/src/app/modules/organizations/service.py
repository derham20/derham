from uuid import UUID, uuid4

from app.api.dependencies import AuthUser, OrgUser
from app.core import storage
from app.core.errors import AppError
from app.generated.db import assignments
from app.modules.activity.service import log_activity
from app.modules.notifications.service import ROLE_LABELS, Note, members_except, notify
from app.modules.organizations.repository import OrganizationRepository
from app.modules.organizations.schemas import (
    InviteIn,
    InviteOut,
    InviteResult,
    MemberOut,
    OrganizationOut,
    PendingInviteOut,
)


MAX_AVATAR_BYTES = 2 * 1024 * 1024
AVATAR_TYPES = {"image/png": "png", "image/jpeg": "jpg", "image/webp": "webp"}


def image_type(data: bytes) -> str | None:
    """The image type from the file's first bytes (never the client's word for it); None if not a picture we take."""
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    return None


def avatar_url(key: str | None) -> str | None:
    """The picture's path on this API. Its version (from the storage key) changes with each picture, so browsers
    can cache it for good."""
    if not key:
        return None
    version = key.rsplit("avatar-", 1)[-1].split(".", 1)[0]
    return f"/organizations/me/avatar?v={version}"


class OrganizationService:
    def __init__(self, repo: OrganizationRepository):
        self.repo = repo

    async def get_my_org(self, user: AuthUser) -> OrganizationOut:
        if user.org_id is None or user.org_name is None or user.role is None:
            raise AppError(404, "You don't belong to an organisation yet")
        org = await self.repo.get_org(user.org_id)
        return OrganizationOut(id=str(user.org_id), name=user.org_name, role=user.role,  # type: ignore[arg-type]
                               avatar_url=avatar_url(org.avatar_key if org else None))

    async def set_avatar(self, user: OrgUser, data: bytes) -> OrganizationOut:
        content_type = image_type(data)
        if content_type is None:
            raise AppError(415, "The picture must be a PNG, JPEG or WebP image")
        old = await self.repo.get_org(user.org_id)
        key = f"organizations/{user.org_id}/avatar-{uuid4().hex}.{AVATAR_TYPES[content_type]}"
        await storage.put_file(key, data, content_type)
        await self.repo.set_avatar(user.org_id, key)
        if old and old.avatar_key:
            await storage.delete_file(old.avatar_key)
        await log_activity(
            self.repo.conn, org_id=user.org_id, actor_id=user.id, action_type="org.avatar_changed",
            target_type="organization", target_id=str(user.org_id), metadata={},
        )
        return OrganizationOut(id=str(user.org_id), name=user.org_name, role=user.role,  # type: ignore[arg-type]
                               avatar_url=avatar_url(key))

    async def remove_avatar(self, user: OrgUser) -> OrganizationOut:
        old = await self.repo.get_org(user.org_id)
        if old and old.avatar_key:
            await self.repo.set_avatar(user.org_id, None)
            await storage.delete_file(old.avatar_key)
            await log_activity(
                self.repo.conn, org_id=user.org_id, actor_id=user.id, action_type="org.avatar_removed",
                target_type="organization", target_id=str(user.org_id), metadata={},
            )
        return OrganizationOut(id=str(user.org_id), name=user.org_name, role=user.role)  # type: ignore[arg-type]

    async def get_avatar(self, user: OrgUser) -> tuple[bytes, str]:
        org = await self.repo.get_org(user.org_id)
        if org is None or not org.avatar_key:
            raise AppError(404, "This organisation has no picture")
        ext = org.avatar_key.rsplit(".", 1)[-1]
        content_type = next(t for t, e in AVATAR_TYPES.items() if e == ext)
        return await storage.get_file(org.avatar_key), content_type

    async def create_org(self, user: AuthUser, name: str) -> OrganizationOut:
        if user.org_id is not None:
            raise AppError(409, "You already belong to an organisation")
        org = await self.repo.create_org(name)
        assert org is not None
        await self.repo.add_member(user.id, org.id, "owner")
        await log_activity(
            self.repo.conn, org_id=org.id, actor_id=user.id, action_type="org.created",
            target_type="organization", target_id=str(org.id), metadata={"name": name},
        )
        return OrganizationOut(id=str(org.id), name=org.name, role="owner")

    async def invite(self, user: OrgUser, data: InviteIn) -> InviteOut:
        results: list[InviteResult] = []
        for email in dict.fromkeys(e.lower() for e in data.emails):  # dedupe, keep order
            existing = await self.repo.get_user_by_email(email)
            membership = await self.repo.get_membership(existing.id) if existing else None
            if membership:
                # One org per user: someone already in any org can't be added to this one.
                results.append(InviteResult(email=email, status="already_member"))
            elif existing:
                await self.repo.add_member(existing.id, user.org_id, data.role)
                results.append(InviteResult(email=email, status="added"))
                await self._log(user, "member.added", email, data.role)
                await notify(self.repo.conn, [Note(
                    existing.id, "member.added",
                    f"{user.full_name} added you to {user.org_name} as {ROLE_LABELS[data.role]}.", "/dashboard")])
            elif await self.repo.get_pending_invite(user.org_id, email):
                results.append(InviteResult(email=email, status="already_invited"))
            else:
                await self.repo.create_invite(user.org_id, email, data.role, user.id)
                results.append(InviteResult(email=email, status="invited"))
                await self._log(user, "invite.sent", email, data.role)
        return InviteOut(org_id=str(user.org_id), results=results)

    async def list_members(self, user: OrgUser) -> list[MemberOut]:
        return [
            MemberOut(user_id=str(m.user_id), role=m.role, email=m.email, full_name=m.full_name)  # type: ignore[arg-type]
            for m in await self.repo.list_members(user.org_id)
        ]

    async def change_role(self, user: OrgUser, member_id: UUID, role: str) -> MemberOut:
        # Like removing yourself: another owner has to do it, so nobody locks themselves out by mistake.
        if member_id == user.id:
            raise AppError(409, "You can't change your own role. Ask another owner.")
        member = await self._member(user, member_id)
        if member.role == "owner" and role != "owner" and await self.repo.count_owners(user.org_id) <= 1:
            raise AppError(409, "The organisation needs at least one owner")
        await self.repo.update_member_role(member_id, user.org_id, role)
        await self._log(user, "member.role_changed", member.email, role)
        if role != member.role:
            await notify(self.repo.conn, [Note(
                member_id, "member.role_changed",
                f"{user.full_name} changed your role in {user.org_name} to {ROLE_LABELS[role]}.",
                "/settings?tab=team")])
        return MemberOut(user_id=str(member_id), role=role, email=member.email, full_name=member.full_name)  # type: ignore[arg-type]

    async def remove_member(self, user: OrgUser, member_id: UUID) -> None:
        if member_id == user.id:
            raise AppError(409, "You can't remove yourself from the organisation")
        member = await self._member(user, member_id)
        await self.repo.remove_member(member_id, user.org_id)
        # Their contract assignments here go too (FR-ACC-01): rejoining later starts from nothing.
        await assignments.AsyncQuerier(self.repo.conn).unassign_member_everywhere(org_id=user.org_id, user_id=member_id)
        await self._log(user, "member.removed", member.email, member.role)
        await notify(self.repo.conn, [Note(
            member_id, "member.removed", f"{user.full_name} removed you from {user.org_name}.")])

    async def list_invites(self, user: OrgUser) -> list[PendingInviteOut]:
        return [
            PendingInviteOut(id=str(i.id), email=i.email, role=i.role, invited_by=i.invited_by)  # type: ignore[arg-type]
            for i in await self.repo.list_pending_invites(user.org_id)
        ]

    async def cancel_invite(self, user: OrgUser, invite_id: UUID) -> None:
        invite = await self.repo.cancel_invite(invite_id, user.org_id)
        if invite is None:
            raise AppError(404, "Invite not found")
        await self._log(user, "invite.cancelled", invite.email, invite.role)

    async def _member(self, user: OrgUser, member_id: UUID):
        member = next((m for m in await self.repo.list_members(user.org_id) if m.user_id == member_id), None)
        if member is None:
            raise AppError(404, "Member not found")
        return member

    async def _log(self, user: OrgUser, action: str, email: str, role: str) -> None:
        await log_activity(
            self.repo.conn, org_id=user.org_id, actor_id=user.id, action_type=action,
            target_type="user", target_id=email, metadata={"role": role},
        )


async def join_pending_invite(repo: OrganizationRepository, user_id: UUID, email: str) -> bool:
    """On registration: join the org that invited this email, if any. Returns whether it joined."""
    invite = await repo.first_pending_invite(email)
    if invite is None:
        return False
    await repo.add_member(user_id, invite.org_id, invite.role)
    await repo.accept_invite(invite.id)
    await log_activity(
        repo.conn, org_id=invite.org_id, actor_id=user_id, action_type="member.joined",
        target_type="user", target_id=email, metadata={"role": invite.role},
    )
    owners = await members_except(repo.conn, invite.org_id, user_id, owners_only=True)
    await notify(repo.conn, [
        Note(owner, "member.joined", f"{email} accepted your invite and joined as {ROLE_LABELS[invite.role]}.",
             "/settings?tab=team")
        for owner in owners])
    return True
