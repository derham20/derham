import asyncio

from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

from app.core.config import settings
from app.modules.activity.service import GENESIS_HASH, entry_hash, log_activity


def test_health(client):
    assert client.get("/health").json() == {"status": "ok"}


def test_not_found_uses_error_shape(client):
    res = client.get("/nope")
    assert res.status_code == 404
    assert res.json() == {"error": {"message": "Not Found", "code": 404}}


def test_activity_log_is_hash_chained(client):
    async def run():
        engine = create_async_engine(settings.database_url)
        async with engine.begin() as conn:
            org_id = (await conn.execute(text("INSERT INTO organizations (name) VALUES ('Acme') RETURNING id"))).scalar_one()
            for i in range(3):
                await log_activity(
                    conn, org_id=org_id, actor_id=None, action_type="test.event",
                    target_type="test", target_id=str(i), metadata={"i": i},
                )
            rows = (await conn.execute(text("SELECT prev_hash, hash FROM activity_log ORDER BY id"))).all()
        await engine.dispose()
        return rows

    rows = asyncio.run(run())
    assert rows[0].prev_hash == GENESIS_HASH
    assert rows[1].prev_hash == rows[0].hash and rows[2].prev_hash == rows[1].hash
    assert len({r.hash for r in rows}) == 3


def test_entry_hash_changes_with_content():
    row = {"target_id": "1", "metadata": {}}
    assert entry_hash(GENESIS_HASH, row) != entry_hash(GENESIS_HASH, {**row, "target_id": "2"})
