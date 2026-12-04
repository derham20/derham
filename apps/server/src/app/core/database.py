from collections.abc import AsyncIterator

from sqlalchemy.ext.asyncio import AsyncConnection, create_async_engine

from app.core.config import settings

engine = create_async_engine(settings.database_url, pool_pre_ping=True)


async def get_conn() -> AsyncIterator[AsyncConnection]:
    # One transaction per request: commits on success, rolls back on any exception.
    async with engine.begin() as conn:
        yield conn
