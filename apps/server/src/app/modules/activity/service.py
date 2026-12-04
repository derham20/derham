import hashlib
import json
from datetime import UTC, datetime
from typing import Any
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncConnection

from app.modules.activity.repository import ActivityRepository, InsertActivityParams

GENESIS_HASH = "0" * 64


def entry_hash(prev_hash: str, row: dict[str, Any]) -> str:
    canonical = json.dumps(row, sort_keys=True, separators=(",", ":"), default=str)
    return hashlib.sha256(f"{prev_hash}|{canonical}".encode()).hexdigest()


async def log_activity(
    conn: AsyncConnection,
    *,
    org_id: UUID,
    actor_id: UUID | None,
    action_type: str,
    target_type: str,
    target_id: str,
    metadata: dict[str, Any] | None = None,
) -> None:
    """Append one hash-chained entry (FR-AUD-01/03). Runs in the caller's transaction."""
    repo = ActivityRepository(conn)
    await repo.lock_chain(org_id)  # serialises writers per org so the chain never forks
    prev_hash = await repo.last_hash(org_id) or GENESIS_HASH
    row = {
        "org_id": str(org_id),
        "actor_id": str(actor_id) if actor_id else None,
        "action_type": action_type,
        "target_type": target_type,
        "target_id": target_id,
        "metadata": metadata or {},
        "created_at": datetime.now(UTC).isoformat(),
    }
    await repo.insert(
        InsertActivityParams(
            org_id=org_id,
            actor_id=actor_id,
            action_type=action_type,
            target_type=target_type,
            target_id=target_id,
            metadata=json.dumps(row["metadata"]),
            created_at=datetime.fromisoformat(row["created_at"]),
            prev_hash=prev_hash,
            hash=entry_hash(prev_hash, row),
        )
    )
