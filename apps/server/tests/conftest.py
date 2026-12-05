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

from dotenv import dotenv_values

# The host port docker compose publishes Postgres on (POSTGRES_PORT in the repo-root .env, default 5432).
PG_PORT = os.environ.get("POSTGRES_PORT") or dotenv_values(Path(__file__).resolve().parents[3] / ".env").get(
    "POSTGRES_PORT") or "5432"
ADMIN_DSN = os.environ.get("TEST_ADMIN_DSN", f"postgresql://derham:derham@localhost:{PG_PORT}/derham")
TEST_DB = "derham_test"
os.environ["DATABASE_URL"] = f"postgresql+asyncpg://derham:derham@localhost:{PG_PORT}/{TEST_DB}"
os.environ["REDIS_URL"] = "redis://localhost:6379/15"
os.environ["S3_BUCKET"] = "derham-test"
os.environ["MASTER_KEYS"] = "v1:" + __import__("base64").b64encode(b"t" * 32).decode()  # tests only: a fixed test key
os.environ["RATE_LIMIT_ENABLED"] = "false"  # tests make many requests fast; test_rate_limit.py turns it on
os.environ["SMTP_HOST"] = ""  # mail off: tests never send real email, whatever .env says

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


@pytest.fixture(autouse=True)
def no_real_llm(monkeypatch):
    """Tests never reach a real AI service: a call no test faked fails at once ("No LLM is configured")."""
    from app.core.config import settings

    monkeypatch.setattr(settings, "llm_base_url", "")
    monkeypatch.setattr(settings, "llm_fast_model", "")
