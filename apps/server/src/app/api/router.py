from fastapi import APIRouter

from app.modules.activity.router import router as activity_router
from app.modules.auth.router import router as auth_router
from app.modules.collab.router import router as collab_router
from app.modules.chat.router import router as chat_router
from app.modules.contracts.router import router as contracts_router
from app.modules.copilot.router import router as copilot_router
from app.modules.health.router import router as health_router
from app.modules.jobs.router import router as jobs_router
from app.modules.notifications.router import router as notifications_router
from app.modules.organizations.router import router as organizations_router
from app.modules.policies.router import router as policies_router

api_router = APIRouter()
api_router.include_router(auth_router)
api_router.include_router(organizations_router)
api_router.include_router(contracts_router)
api_router.include_router(collab_router)
api_router.include_router(copilot_router)
api_router.include_router(activity_router)
api_router.include_router(jobs_router)
api_router.include_router(policies_router)
api_router.include_router(chat_router)
api_router.include_router(notifications_router)
api_router.include_router(health_router)


@api_router.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}
