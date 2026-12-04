"""Tests run against real Postgres + Redis (docker compose up -d postgres redis).

A fresh `derham_test` database is built from sql/schema for each test session,
and every test starts from empty tables.
"""

import asyncio
import os
from pathlib import Path

import asyncpg
import pytest
from redis.asyncio import Redis

ADMIN_DSN = os.environ.get("TEST_ADMIN_DSN", "postgresql://derham:derham@localhost:5432/derham")
TEST_DB = "derham_test"
os.environ["DATABASE_URL"] = f"postgresql+asyncpg://derham:derham@localhost:5432/{TEST_DB}"
os.environ["REDIS_URL"] = "redis://localhost:6379/15"
os.environ["S3_BUCKET"] = "derham-test"

SCHEMA_DIR = Path(__file__).resolve().parents[1] / "sql" / "schema"


async def _create_test_db() -> None:
    admin = await asyncpg.connect(ADMIN_DSN)
    try:
        await admin.execute(f"DROP DATABASE IF EXISTS {TEST_DB} WITH (FORCE)")
        await admin.execute(f"CREATE DATABASE {TEST_DB}")
    finally:
        await admin.close()
    conn = await asyncpg.connect(ADMIN_DSN.rsplit("/", 1)[0] + f"/{TEST_DB}")
    try:
        for f in sorted(SCHEMA_DIR.glob("*.sql")):
            await conn.execute(f.read_text())
    finally:
        await conn.close()


async def _truncate_all() -> None:
    conn = await asyncpg.connect(ADMIN_DSN.rsplit("/", 1)[0] + f"/{TEST_DB}")
    try:
        tables = await conn.fetch("SELECT tablename FROM pg_tables WHERE schemaname = 'public'")
        if tables:
            names = ", ".join(t["tablename"] for t in tables)
            await conn.execute(f"TRUNCATE {names} RESTART IDENTITY CASCADE")
    finally:
        await conn.close()
    r = Redis.from_url(os.environ["REDIS_URL"])
    await r.flushdb()
    await r.aclose()


@pytest.fixture(scope="session", autouse=True)
def test_database():
    asyncio.run(_create_test_db())


@pytest.fixture
def client():
    from fastapi.testclient import TestClient

    from app.main import app

    asyncio.run(_truncate_all())
    with TestClient(app) as c:
        yield c
