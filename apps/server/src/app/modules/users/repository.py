from sqlalchemy.ext.asyncio import AsyncConnection

from app.generated.db import models
from app.generated.db.users import AsyncQuerier


class UserRepository:
    def __init__(self, conn: AsyncConnection):
        self.q = AsyncQuerier(conn)

    async def get(self, user_id: int) -> models.User | None:
        return await self.q.get_user(id=user_id)

    async def create(self, email: str, name: str) -> models.User | None:
        return await self.q.create_user(email=email, name=name)
