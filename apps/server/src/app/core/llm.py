"""OpenAI-compatible chat client (Qwen/DashScope, OpenAI, Groq, Ollama...), configured from .env."""

import asyncio
import hashlib
import json
import logging
import random
import time
from collections.abc import AsyncIterator
from typing import Any

import httpx
from pydantic import BaseModel, ValidationError

from app.core.config import settings
from app.core.crypto import open_cache, seal_cache
from app.core.redis import redis

log = logging.getLogger(__name__)

CACHE_PREFIX = "llm:json:"
CACHE_TTL = 7 * 24 * 3600  # a week: rule or model changes come through by then


class LLMError(Exception):
    """The model was unreachable or returned something unusable. Message is safe to show users."""


class OverthoughtError(LLMError):
    """A reasoning model spent its whole answer thinking and wrote nothing: asking again with less thinking works."""


RETRYABLE = {429, 500, 502, 503, 504}
_semaphores: dict[asyncio.AbstractEventLoop, asyncio.Semaphore] = {}


def _slots() -> asyncio.Semaphore:
    """At most LLM_MAX_CONCURRENCY calls in flight in this process: concurrent analyses share the provider's rate
    limit instead of multiplying their parallel calls past it. (One per event loop: a semaphore is bound to its.)"""
    loop = asyncio.get_running_loop()
    if loop not in _semaphores:
        _semaphores[loop] = asyncio.Semaphore(settings.llm_max_concurrency)
    return _semaphores[loop]


def _wait(res: httpx.Response, attempt: int) -> float:
    """How long to wait before trying again: the provider's Retry-After when it gives one (capped), else 2, 4, 8 s
    with a little jitter so waiting calls don't all come back at once."""
    try:
        return min(60.0, max(0.0, float(res.headers.get("retry-after", ""))))
    except ValueError:
        return min(30.0, 2.0 ** (attempt + 1)) + random.uniform(0, 1)


async def _post(body: dict[str, Any], timeout: float) -> httpx.Response:
    """The request, retried with backoff on a rate limit (429) or a temporary server error."""
    for attempt in range(settings.llm_retries + 1):
        try:
            async with httpx.AsyncClient(timeout=timeout) as client:
                res = await client.post(
                    f"{settings.llm_base_url.rstrip('/')}/chat/completions",
                    headers={"Authorization": f"Bearer {settings.llm_api_key}"},
                    json=body,
                )
        except httpx.HTTPError as exc:
            raise LLMError(f"The AI service is unreachable ({type(exc).__name__})") from exc
        if res.status_code not in RETRYABLE or attempt == settings.llm_retries:
            return res
        wait = _wait(res, attempt)
        log.info("llm: %s, retrying in %.1fs (%d/%d)", res.status_code, wait, attempt + 1, settings.llm_retries)
        await asyncio.sleep(wait)
    raise AssertionError("unreachable")


async def chat(messages: list[dict[str, Any]], *, json_mode: bool = False, timeout: float = 240,
               model: str | None = None, effort: str | None = None, max_tokens: int | None = None) -> str:
    """One completion. `effort`: how hard a reasoning model thinks ("low" for mechanical work), when supported."""
    if not (settings.llm_base_url and settings.llm_api_key and settings.llm_model):
        raise LLMError("No LLM is configured (set LLM_BASE_URL, LLM_API_KEY and LLM_MODEL in .env)")
    body: dict[str, Any] = {"model": model or settings.llm_model, "messages": messages, "temperature": 0.1,
                            "max_tokens": max_tokens or settings.llm_max_tokens}
    if json_mode:
        body["response_format"] = {"type": "json_object"}
    if effort:
        body["reasoning_effort"] = effort
    started = time.monotonic()
    async with _slots():
        res = await _post(body, timeout)
    if res.status_code != 200:
        try:
            detail = res.json()["error"]["message"]
        except (ValueError, KeyError, TypeError):
            detail = res.text[:200]
        raise LLMError(f"The AI service returned {res.status_code}: {detail}")
    try:
        data = res.json()
        choice = data["choices"][0]
        content = choice["message"]["content"] or ""
    except (ValueError, KeyError, IndexError, TypeError) as exc:
        raise LLMError("The AI service returned an unexpected response") from exc
    usage = data.get("usage") or {}
    log.info("llm: %s effort=%s %.1fs in=%s out=%s reasoning=%s stop=%s", body["model"], effort or "default",
             time.monotonic() - started, usage.get("prompt_tokens"), usage.get("completion_tokens"),
             (usage.get("completion_tokens_details") or {}).get("reasoning_tokens"), choice.get("finish_reason"))
    if not content and choice.get("finish_reason") == "length":
        raise OverthoughtError("The AI used its whole answer on reasoning and returned nothing")
    return content


def cache_key(messages: list[dict[str, Any]], schema: type[BaseModel], model: str | None,
              effort: str | None = None) -> str:
    """The same question (model, effort, answer shape, every message) gets the same key."""
    raw = json.dumps({"model": model or settings.llm_model, "effort": effort or "", "schema": schema.__name__,
                      "messages": messages},
                     sort_keys=True, ensure_ascii=False)
    return CACHE_PREFIX + hashlib.sha256(raw.encode()).hexdigest()


async def chat_json[T: BaseModel](messages: list[dict[str, Any]], schema: type[T], *, model: str | None = None,
                                  cached: bool = False, light: bool = False, max_tokens: int | None = None) -> T:
    """Ask for JSON and validate it. One retry with the validation error fed back.

    `cached`: an identical question asked before (same model, shape and messages) is answered from Redis, for a
    week, without calling the model: re-checking unchanged text costs nothing and gives the same answer. A cache
    that's down or holds something unreadable is simply skipped.

    `light`: mechanical work (splitting, routing, finding facts): the model thinks little (LLM_LIGHT_EFFORT)."""
    effort = settings.llm_light_effort if light else None
    key = cache_key(messages, schema, model, effort) if cached else None
    if key:
        try:
            hit = open_cache(await redis.get(key))  # sealed: Redis holds no contract text in the clear
            if hit:
                return schema.model_validate_json(hit)
        except Exception as exc:  # Redis down, or an answer from an older shape: ask the model
            log.info("llm cache: skipped (%s)", type(exc).__name__)
    result = await _chat_json(messages, schema, model=model, effort=effort, max_tokens=max_tokens)
    if key:
        try:
            await redis.set(key, seal_cache(result.model_dump_json()), ex=CACHE_TTL)
        except Exception as exc:
            log.info("llm cache: not stored (%s)", type(exc).__name__)
    return result


async def _chat_json[T: BaseModel](messages: list[dict[str, Any]], schema: type[T], *, model: str | None = None,
                                   effort: str | None = None, max_tokens: int | None = None) -> T:
    # JSON mode needs the word "JSON" in the prompt on some providers (Qwen answers 400 otherwise).
    messages = [*messages, {"role": "system", "content": "Reply with JSON only."}]
    reply = await chat(messages, json_mode=True, model=model, effort=effort, max_tokens=max_tokens)
    for attempt in range(2):
        try:
            return schema.model_validate(json.loads(reply))
        except (ValueError, ValidationError) as exc:
            if attempt == 1:
                # Never the reply itself in the logs: it quotes the contract.
                log.warning("llm: %s didn't fit (%s); reply was %d characters", schema.__name__,
                            type(exc).__name__, len(reply))
                raise LLMError("The AI returned data in an unexpected format") from exc
            reply = await chat(
                [*messages, {"role": "assistant", "content": reply},
                 {"role": "user", "content": f"That JSON was invalid: {str(exc)[:500]}. Reply with corrected JSON only."}],
                json_mode=True, model=model, effort=effort, max_tokens=max_tokens,
            )
    raise AssertionError("unreachable")


async def chat_stream(messages: list[dict[str, Any]], *, tools: list[dict[str, Any]] | None = None,
                      tool_choice: str = "auto", timeout: float = 240) -> AsyncIterator[dict[str, Any]]:
    """Streams {"type": "token", "text"} as the model writes, then one {"type": "tool_calls", "calls": [{id, name,
    arguments}]} if it chose to call tools instead of (or after) answering. tool_choice "none" makes it answer."""
    if not (settings.llm_base_url and settings.llm_api_key and settings.llm_model):
        raise LLMError("No LLM is configured (set LLM_BASE_URL, LLM_API_KEY and LLM_MODEL in .env)")
    body: dict[str, Any] = {"model": settings.llm_model, "messages": messages, "temperature": 0.2, "stream": True,
                            "max_tokens": settings.llm_max_tokens}
    if tools:
        body |= {"tools": tools, "tool_choice": tool_choice}
    calls: dict[int, dict[str, str]] = {}
    try:
        async with httpx.AsyncClient(timeout=timeout) as client, client.stream(
            "POST", f"{settings.llm_base_url.rstrip('/')}/chat/completions",
            headers={"Authorization": f"Bearer {settings.llm_api_key}"}, json=body,
        ) as res:
            if res.status_code != 200:
                raw = await res.aread()
                try:
                    detail = json.loads(raw)["error"]["message"]
                except (ValueError, KeyError, TypeError):
                    detail = raw[:200].decode(errors="replace")
                raise LLMError(f"The AI service returned {res.status_code}: {detail}")
            async for line in res.aiter_lines():
                if not line.startswith("data:"):
                    continue
                data = line[5:].strip()
                if data == "[DONE]":
                    break
                try:
                    choices = json.loads(data).get("choices") or []
                except ValueError:
                    continue
                delta = (choices[0].get("delta") or {}) if choices else {}
                if delta.get("content"):
                    yield {"type": "token", "text": delta["content"]}
                for tc in delta.get("tool_calls") or []:
                    call = calls.setdefault(tc.get("index", 0), {"id": "", "name": "", "arguments": ""})
                    call["id"] = tc.get("id") or call["id"]
                    fn = tc.get("function") or {}
                    call["name"] += fn.get("name") or ""
                    call["arguments"] += fn.get("arguments") or ""
    except httpx.HTTPError as exc:
        raise LLMError(f"The AI service is unreachable ({type(exc).__name__})") from exc
    if calls:
        yield {"type": "tool_calls", "calls": [calls[i] for i in sorted(calls)]}
