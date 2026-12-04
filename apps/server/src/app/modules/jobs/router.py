import asyncio
from collections.abc import AsyncIterable
from typing import Annotated, Any

from fastapi import APIRouter, Depends
from fastapi.sse import EventSourceResponse

from app.api.dependencies import StreamMember
from app.core.errors import AppError
from app.modules.jobs.store import TERMINAL, get_job

router = APIRouter(prefix="/jobs", tags=["jobs"])

POLL_SECONDS = 0.5


def public(job: dict[str, Any]) -> dict[str, Any]:
    return {k: job[k] for k in ("job_id", "job_type", "status", "progress", "stage_message", "result", "error")}


async def visible_job(job_id: str, user: StreamMember) -> dict[str, Any]:
    job = await get_job(job_id)
    if job is None or job["org_id"] != str(user.org_id):
        raise AppError(404, "Job not found")
    return job


# Resolved before the stream starts, so a missing job is a real 404, not a broken stream.
VisibleJob = Annotated[dict[str, Any], Depends(visible_job)]


@router.get("/{job_id}")
async def get_job_status(job: VisibleJob) -> dict[str, Any]:
    return public(job)


@router.get("/{job_id}/stream", response_class=EventSourceResponse)
async def stream_job(job: VisibleJob) -> AsyncIterable[dict[str, Any]]:
    """SSE of JobUpdate: the current state first, then every change, ending at a terminal state."""
    last = None
    while True:
        update = public(job)
        if update != last:
            yield update
            last = update
        if job["status"] in TERMINAL:
            return
        await asyncio.sleep(POLL_SECONDS)
        job = await get_job(job["job_id"]) or {**job, "status": "failed", "error": "Job expired"}
