from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status

from app.api.dependencies import DbConn
from app.modules.users.repository import UserRepository
from app.modules.users.schemas import UserCreate, UserOut
from app.modules.users.service import UserService

router = APIRouter(prefix="/users", tags=["users"])


def get_user_service(conn: DbConn) -> UserService:
    return UserService(UserRepository(conn))


Service = Annotated[UserService, Depends(get_user_service)]


@router.post("", response_model=UserOut, status_code=status.HTTP_201_CREATED)
async def create_user(data: UserCreate, service: Service) -> UserOut:
    return await service.create(data)


@router.get("/{user_id}", response_model=UserOut)
async def get_user(user_id: int, service: Service) -> UserOut:
    user = await service.get(user_id)
    if user is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "User not found")
    return user
