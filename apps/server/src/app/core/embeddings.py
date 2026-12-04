"""OpenAI-compatible embeddings client (NVIDIA API catalog, Qwen/DashScope, OpenAI...), configured from .env."""

import asyncio
from typing import Literal

import httpx

from app.core.config import settings

# NVIDIA's retrieval models embed a question and a passage differently ("query" vs "passage"); other providers
# reject the field, so it is only sent to NVIDIA.
InputType = Literal["query", "passage"]


class EmbeddingError(Exception):
    """The embedding service was unreachable or refused the request. Message is safe to show users."""


def embeddings_configured() -> bool:
    return bool(settings.embed_base_url and settings.embed_api_key and settings.embed_model)


def _is_nvidia() -> bool:
    return "api.nvidia.com" in settings.embed_base_url


async def embed(texts: list[str], input_type: InputType, *, timeout: float = 90) -> list[list[float]]:
    """One vector per text, in order. Retries rate limits and server errors with backoff."""
    return (await embed_counted(texts, input_type, timeout=timeout))[0]


async def embed_counted(texts: list[str], input_type: InputType, *, timeout: float = 90) -> tuple[list[list[float]], int]:
    """Like embed, plus the tokens the provider billed (0 if it doesn't say)."""
    if not embeddings_configured():
        raise EmbeddingError("No embedding model is configured (set EMBED_BASE_URL, EMBED_API_KEY and EMBED_MODEL)")
    body: dict = {"model": settings.embed_model, "input": texts, "dimensions": settings.embed_dim,
                  "encoding_format": "float"}
    if _is_nvidia():
        body |= {"input_type": input_type, "truncate": "END"}
    url = f"{settings.embed_base_url.rstrip('/')}/embeddings"
    headers = {"Authorization": f"Bearer {settings.embed_api_key}"}
    async with httpx.AsyncClient(timeout=timeout) as client:
        for attempt in range(6):
            try:
                res = await client.post(url, headers=headers, json=body)
            except httpx.HTTPError as exc:
                if attempt == 5:
                    raise EmbeddingError(f"The embedding service is unreachable ({type(exc).__name__})") from exc
                await asyncio.sleep(2**attempt)
                continue
            if res.status_code == 200:
                data = sorted(res.json()["data"], key=lambda d: d["index"])
                vectors = [d["embedding"] for d in data]
                if len(vectors) != len(texts) or any(len(v) != settings.embed_dim for v in vectors):
                    raise EmbeddingError(f"The embedding service returned vectors of the wrong size "
                                         f"(expected {len(texts)} x {settings.embed_dim})")
                return vectors, int((res.json().get("usage") or {}).get("total_tokens") or 0)
            if res.status_code in (429, 500, 502, 503, 504) and attempt < 5:
                await asyncio.sleep(2**attempt)
                continue
            try:
                detail = res.json().get("error") or res.json().get("detail") or res.text[:200]
                detail = detail.get("message", detail) if isinstance(detail, dict) else detail
            except ValueError:
                detail = res.text[:200]
            raise EmbeddingError(f"The embedding service returned {res.status_code}: {detail}")
    raise AssertionError("unreachable")


def to_pgvector(vector: list[float]) -> str:
    """pgvector's text format; queries cast it with ::vector."""
    return "[" + ",".join(f"{x:.7g}" for x in vector) + "]"
