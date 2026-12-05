"""Background jobs (FR-PIPE-02). State lives in Redis so the UI can resume a stream after a reload."""

import asyncio
import json
import logging
import uuid
from collections.abc import Awaitable, Callable
from typing import Any

from app.core.redis import redis
from app.core.crypto import open_cache, seal_cache

log = logging.getLogger(__name__)

JOB_TTL_SECONDS = 24 * 3600
TERMINAL = {"completed", "failed"}

_tasks: set[asyncio.Task] = set()  # keep references so tasks aren't garbage-collected mid-run


def _key(job_id: str) -> str:
    return f"job:{job_id}"


def _contract_key(contract_id: uuid.UUID | str) -> str:
    return f"contract-job:{contract_id}"


# shortcut: a server crash mid-job leaves the contract "busy" until this expires; a worker queue would fix it.
CONTRACT_LOCK_SECONDS = 30 * 60


async def create_job(org_id: uuid.UUID, job_type: str, contract_id: uuid.UUID | None = None,
                     user_id: uuid.UUID | None = None) -> str | None:
    """Returns the job id, or None when the contract already has a job running.
    `user_id`: who started it; they get a notification when it ends (FR-NOT-01)."""
    job_id = str(uuid.uuid4())
    if contract_id and not await redis.set(_contract_key(contract_id), job_id, ex=CONTRACT_LOCK_SECONDS, nx=True):
        return None
    job = {
        "job_id": job_id, "job_type": job_type, "org_id": str(org_id),
        "contract_id": str(contract_id) if contract_id else None,
        "user_id": str(user_id) if user_id else None,
        "status": "pending", "progress": 0, "stage_message": "Queued", "result": None, "error": None,
    }
    await redis.set(_key(job_id), seal_cache(json.dumps(job)), ex=JOB_TTL_SECONDS)
    return job_id


async def get_job(job_id: str) -> dict[str, Any] | None:
    # Sealed in Redis (core/crypto.seal_cache): a job's result holds clauses and findings.
    raw = open_cache(await redis.get(_key(job_id)))
    return json.loads(raw) if raw else None


async def update_job(job_id: str, **fields: Any) -> None:
    job = await get_job(job_id)
    if job is None:
        return
    was_over = job["status"] in TERMINAL
    job.update(fields)
    over = job["status"] in TERMINAL
    if over and job["contract_id"]:
        # The contract is free before the job reads as finished: whoever waits for "completed" can start the next
        # job at once (it was freed after the notification, so a quick next step got "already being processed").
        # Only clear the pointer if it still points at this job.
        if await redis.get(_contract_key(job["contract_id"])) == job_id:
            await redis.delete(_contract_key(job["contract_id"]))
    await redis.set(_key(job_id), seal_cache(json.dumps(job, default=str)), ex=JOB_TTL_SECONDS)
    if over and not was_over:
        from app.modules.notifications.service import job_finished  # avoids an import cycle

        await job_finished(job)


async def active_job_for(contract_id: uuid.UUID | str) -> dict[str, Any] | None:
    job_id = await redis.get(_contract_key(contract_id))
    job = await get_job(job_id) if job_id else None
    return job if job and job["status"] not in TERMINAL else None


def spawn(job_id: str, work: Callable[[], Awaitable[Any]]) -> None:
    """Run `work` in the background; any uncaught error marks the job failed."""

    async def run() -> None:
        try:
            await work()
        except Exception as exc:  # noqa: BLE001 — the job must always end in a terminal state
            log.exception("job %s crashed", job_id)
            await update_job(job_id, status="failed", progress=100, error=str(exc) or "Job failed")

    task = asyncio.create_task(run())
    _tasks.add(task)
    task.add_done_callback(_tasks.discard)
