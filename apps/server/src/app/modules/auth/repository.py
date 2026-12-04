from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncConnection

from app.generated.db import models, organizations, users


class AuthRepository:
    def __init__(self, conn: AsyncConnection):
        self.users = users.AsyncQuerier(conn)
        self.orgs = organizations.AsyncQuerier(conn)

    async def create_user(self, email: str, password_hash: str, full_name: str) -> models.User | None:
        return await self.users.create_user(email=email, password_hash=password_hash, full_name=full_name)

    async def get_user(self, user_id: UUID) -> models.User | None:
        return await self.users.get_user(id=user_id)

    async def get_user_by_email(self, email: str) -> models.User | None:
        return await self.users.get_user_by_email(email=email)

    async def update_name(self, user_id: UUID, full_name: str) -> models.User | None:
        return await self.users.update_user_name(id=user_id, full_name=full_name)

    async def update_password(self, user_id: UUID, password_hash: str) -> None:
        await self.users.update_user_password(id=user_id, password_hash=password_hash)

    async def get_membership(self, user_id: UUID) -> organizations.GetMembershipRow | None:
        return await self.orgs.get_membership(user_id=user_id)
