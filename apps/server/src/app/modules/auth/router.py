from typing import Annotated

from fastapi import APIRouter, Cookie, Depends, Request, Response

from app.api.dependencies import CurrentUser, DbConn
from app.core.config import settings
from app.modules.auth.repository import AuthRepository
from app.modules.auth.schemas import ChangePasswordIn, LoginIn, RegisterIn, StatusOut, UpdateProfileIn, UserOut
from app.modules.auth.service import AuthService, create_session, delete_session
from app.modules.organizations.repository import OrganizationRepository
from app.modules.organizations.service import join_pending_invite
from app.core.ratelimit import LOGIN, PASSWORD, REGISTER, client_ip, limited

router = APIRouter(prefix="/auth", tags=["auth"])


def get_auth_service(conn: DbConn) -> AuthService:
    return AuthService(AuthRepository(conn))


Service = Annotated[AuthService, Depends(get_auth_service)]


async def start_session(response: Response, user_id) -> None:
    response.set_cookie(
        settings.session_cookie,
        await create_session(user_id),
        max_age=settings.session_ttl_seconds,
        httponly=True,
        samesite="lax",
        secure=settings.cookie_secure,
    )


@router.post("/register", status_code=201, dependencies=[Depends(limited(REGISTER, by="ip"))])
async def register(data: RegisterIn, response: Response, service: Service, conn: DbConn) -> UserOut:
    user = await service.register(data)
    joined_org = await join_pending_invite(OrganizationRepository(conn), user.id, user.email)
    await start_session(response, user.id)
    return await service.user_out(user, joined_org)


@router.post("/login", dependencies=[Depends(limited(LOGIN, by="ip"))])
async def login(data: LoginIn, request: Request, response: Response, service: Service) -> UserOut:
    user = await service.login(data, client_ip(request))
    await start_session(response, user.id)
    return await service.user_out(user)


@router.post("/logout")
async def logout(
    response: Response,
    session: Annotated[str | None, Cookie(alias=settings.session_cookie)] = None,
) -> StatusOut:
    if session:
        await delete_session(session)
    response.delete_cookie(settings.session_cookie)
    return StatusOut(status="ok")


@router.get("/me")
async def me(user: CurrentUser) -> UserOut:
    return UserOut(
        id=str(user.id), email=user.email, full_name=user.full_name, created_at=user.created_at,
        org_id=str(user.org_id) if user.org_id else None,
    )


@router.patch("/me")
async def update_me(data: UpdateProfileIn, user: CurrentUser, service: Service) -> UserOut:
    return await service.user_out(await service.update_name(user.id, data.full_name))


@router.post("/change-password", dependencies=[Depends(limited(PASSWORD))])
async def change_password(data: ChangePasswordIn, user: CurrentUser, service: Service) -> StatusOut:
    await service.change_password(user.id, data)
    return StatusOut(status="ok")
