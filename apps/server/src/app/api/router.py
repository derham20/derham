from fastapi import APIRouter

from app.modules.auth.router import router as auth_router

api_router = APIRouter()
api_router.include_router(auth_router)


@api_router.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}
