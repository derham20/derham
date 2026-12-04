from app.modules.users.repository import UserRepository
from app.modules.users.schemas import UserCreate, UserOut


class UserService:
    def __init__(self, repo: UserRepository):
        self.repo = repo

    async def get(self, user_id: int) -> UserOut | None:
        user = await self.repo.get(user_id)
        return UserOut.model_validate(user) if user else None

    async def create(self, data: UserCreate) -> UserOut:
        user = await self.repo.create(email=data.email.lower(), name=data.name)
        return UserOut.model_validate(user)
