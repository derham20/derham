from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.router import api_router
from app.core.config import settings
from app.core.database import engine
from app.core.errors import install_error_handlers
from app.core.redis import redis
from app.modules.notifications.hub import hub


@asynccontextmanager
async def lifespan(_: FastAPI):
    yield
    await hub.stop()
    await engine.dispose()
    await redis.aclose()


app = FastAPI(title="Derham API", lifespan=lifespan)

# Client sends cookies (credentials: "include"), so origins must be explicit, never "*".
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

install_error_handlers(app)
app.include_router(api_router)
