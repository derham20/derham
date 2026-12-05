import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.router import api_router
from app.core.config import settings
from app.core.database import engine
from app.core.errors import install_error_handlers
from app.core.ratelimit import RateLimitMiddleware
from app.core.redis import redis
from app.modules.collab.rooms import rooms
from app.modules.notifications.hub import hub

# The app's own info lines (AI call times, cache skips…) next to uvicorn's; httpx's per-request lines stay out.
logging.basicConfig(level=logging.INFO, format="%(levelname)s:     %(name)s: %(message)s")
logging.getLogger("httpx").setLevel(logging.WARNING)


@asynccontextmanager
async def lifespan(_: FastAPI):
    yield
    await rooms.flush_all()  # save what people typed since the last save (needs the database, so first)
    await hub.stop()  # the notification listener
    await engine.dispose()
    await redis.aclose()


app = FastAPI(title="Derham API", lifespan=lifespan)

# Every request counts against the general rate limit (core/ratelimit.py). Added before CORS so CORS stays the
# outer layer: a 429 still carries the CORS headers the browser needs to read it.
app.add_middleware(RateLimitMiddleware)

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
