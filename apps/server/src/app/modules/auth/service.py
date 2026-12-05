import hashlib
from uuid import UUID

from app.core.config import settings
from app.core.errors import AppError
from app.core.ratelimit import RateLimited
from app.core.redis import redis
from app.core.security import DUMMY_HASH, hash_password, new_token, verify_password
from app.generated.db import models
from app.modules.auth.repository import AuthRepository
from app.modules.auth.schemas import ChangePasswordIn, LoginIn, RegisterIn, UserOut

LOGIN_MAX_ATTEMPTS = 10
LOGIN_WINDOW_SECONDS = 15 * 60


def to_user_out(user: models.User, joined_org: bool = False, org_id: UUID | None = None) -> UserOut:
    return UserOut(id=str(user.id), email=user.email, full_name=user.full_name, created_at=user.created_at,
                   joined_org=joined_org, org_id=str(org_id) if org_id else None)


def _session_key(token: str) -> str:
    """Redis keeps a hash of the token, never the token: reading Redis gives nothing to log in with."""
    return "session:" + hashlib.sha256(token.encode()).hexdigest()


async def create_session(user_id: UUID) -> str:
    token = new_token()
    await redis.set(_session_key(token), str(user_id), ex=settings.session_ttl_seconds)
    return token


async def session_user_id(token: str) -> UUID | None:
    value = await redis.get(_session_key(token))
    return UUID(value) if value else None


async def delete_session(token: str) -> None:
    await redis.delete(_session_key(token))


class AuthService:
    def __init__(self, repo: AuthRepository):
        self.repo = repo

    async def user_out(self, user: models.User, joined_org: bool = False) -> UserOut:
        """The user as /auth/me returns it. The client caches login/register answers as the current user, and its
        app shell sends a user without org_id to onboarding."""
        m = await self.repo.get_membership(user.id)
        return to_user_out(user, joined_org, m.org_id if m else None)

    async def register(self, data: RegisterIn) -> models.User:
        email = data.email.lower()
        if await self.repo.get_user_by_email(email):
            raise AppError(409, "An account with this email already exists")
        user = await self.repo.create_user(email, hash_password(data.password), data.full_name)
        assert user is not None
        return user

    async def login(self, data: LoginIn, client_ip: str) -> models.User:
        email = data.email.lower()
        key = f"login-attempts:{email}:{client_ip}"
        attempts = await redis.incr(key)
        if attempts == 1:
            await redis.expire(key, LOGIN_WINDOW_SECONDS)
        if attempts > LOGIN_MAX_ATTEMPTS:
            raise RateLimited(max(1, await redis.ttl(key)))

        user = await self.repo.get_user_by_email(email)
        if not verify_password(data.password, user.password_hash if user else DUMMY_HASH) or user is None:
            raise AppError(401, "Invalid email or password")
        await redis.delete(key)
        return user

    async def change_password(self, user_id: UUID, data: ChangePasswordIn) -> None:
        user = await self.repo.get_user(user_id)
        if user is None or not verify_password(data.current_password, user.password_hash):
            raise AppError(400, "Current password is incorrect")
        await self.repo.update_password(user_id, hash_password(data.new_password))

    async def update_name(self, user_id: UUID, full_name: str) -> models.User:
        user = await self.repo.update_name(user_id, full_name)
        assert user is not None
        return user
