"""FR-AI-11: which AI parts are up, so the UI disables only what is down. Polled every 30 s by every open page,
so it never spends tokens (model lists only) and caches its answer for CACHE_SECONDS."""

import asyncio
import time
from typing import Any
from urllib.parse import urlparse

import httpx
from fastapi import APIRouter
from pydantic import BaseModel

from app.core.config import settings
from app.core.database import engine
from app.modules.legal.repository import LegalRepository

router = APIRouter(tags=["health"])

CACHE_SECONDS = 30
_cache: tuple[float, "LlmHealthOut"] | None = None
_lock = asyncio.Lock()


class ProviderHealth(BaseModel):
    reachable: bool
    error: str | None = None
    note: str | None = None
    models_available: list[str] | None = None
    missing_models: list[str] | None = None


class ServiceHealth(BaseModel):
    reachable: bool
    error: str | None = None


class LlmHealthOut(BaseModel):
    provider: str
    model: str | None
    embed_model: str
    llm: ProviderHealth
    # The client calls the vector store "qdrant"; it is pgvector (legal_articles.embedding) since the law corpus.
    qdrant: ServiceHealth
    # The chat engine (FR-AI-10): reachable when the LLM is.
    hermes: ServiceHealth


def provider_name(base_url: str) -> str:
    host = urlparse(base_url).hostname or ""
    if "qwen" in host or "dashscope" in host or "aliyun" in host:
        return "qwen"
    if "nvidia" in host:
        return "nvidia"
    return host.removeprefix("api.") or "none"


async def _models(base_url: str, api_key: str) -> tuple[list[str] | None, str | None]:
    try:
        async with httpx.AsyncClient(timeout=8) as client:
            res = await client.get(f"{base_url.rstrip('/')}/models", headers={"Authorization": f"Bearer {api_key}"})
    except httpx.HTTPError as exc:
        return None, f"Unreachable ({type(exc).__name__})"
    if res.status_code != 200:
        return None, f"The provider answered {res.status_code}"
    return [m.get("id", "") for m in res.json().get("data") or []], None


async def _llm() -> ProviderHealth:
    if not (settings.llm_base_url and settings.llm_api_key and settings.llm_model):
        return ProviderHealth(reachable=False, error="No LLM is configured (LLM_BASE_URL, LLM_API_KEY, LLM_MODEL)")
    models, error = await _models(settings.llm_base_url, settings.llm_api_key)
    if models is None:
        return ProviderHealth(reachable=False, error=error)
    if settings.llm_model not in models:
        return ProviderHealth(reachable=False, error=f"The model {settings.llm_model} isn't available",
                              missing_models=[settings.llm_model])
    return ProviderHealth(reachable=True, models_available=[settings.llm_model])


async def _vectors() -> ServiceHealth:
    try:
        async with engine.connect() as conn:
            stats = await LegalRepository(conn).stats()
    except Exception as exc:  # noqa: BLE001 — health reports, it doesn't raise
        return ServiceHealth(reachable=False, error=f"Database unreachable ({type(exc).__name__})")
    if not stats or not stats.articles:
        return ServiceHealth(reachable=False, error="The Algerian law corpus isn't loaded (make seed-law)")
    if not stats.embedded:
        return ServiceHealth(reachable=False, error="The law corpus isn't embedded yet (make seed-law): "
                                                    "search uses full text only")
    if settings.embed_base_url and settings.embed_api_key:
        models, error = await _models(settings.embed_base_url, settings.embed_api_key)
        if models is None:
            return ServiceHealth(reachable=False, error=f"Embedding service: {error}; search uses full text only")
    return ServiceHealth(reachable=True)


async def llm_health() -> LlmHealthOut:
    global _cache
    async with _lock:
        if _cache and time.monotonic() - _cache[0] < CACHE_SECONDS:
            return _cache[1]
        llm, vectors = await asyncio.gather(_llm(), _vectors())
        out = LlmHealthOut(
            provider=provider_name(settings.llm_base_url), model=settings.llm_model or None,
            embed_model=settings.embed_model or "none", llm=llm, qdrant=vectors,
            hermes=ServiceHealth(reachable=llm.reachable, error=None if llm.reachable else llm.error),
        )
        _cache = (time.monotonic(), out)
        return out


@router.get("/health/llm", response_model_exclude_none=True)
async def get_llm_health() -> LlmHealthOut:
    return await llm_health()


def reset_cache() -> Any:
    """Tests: forget the cached answer."""
    global _cache
    _cache = None
