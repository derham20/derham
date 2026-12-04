from fastapi import APIRouter

from app.modules.users.router import router as users_router

api_router = APIRouter()
api_router.include_router(users_router)


@api_router.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}
