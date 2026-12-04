"""OpenAI-compatible chat client (Qwen/DashScope, OpenAI, Groq, Ollama...), configured from .env."""

import hashlib
import json
import logging
from collections.abc import AsyncIterator
from typing import Any

import httpx
from pydantic import BaseModel, ValidationError

from app.core.config import settings
from app.core.redis import redis

log = logging.getLogger(__name__)

CACHE_PREFIX = "llm:json:"
CACHE_TTL = 7 * 24 * 3600  # a week: rule or model changes come through by then


class LLMError(Exception):
    """The model was unreachable or returned something unusable. Message is safe to show users."""


async def chat(messages: list[dict[str, Any]], *, json_mode: bool = False, timeout: float = 240,
               model: str | None = None) -> str:
    if not (settings.llm_base_url and settings.llm_api_key and settings.llm_model):
        raise LLMError("No LLM is configured (set LLM_BASE_URL, LLM_API_KEY and LLM_MODEL in .env)")
    body: dict[str, Any] = {"model": model or settings.llm_model, "messages": messages, "temperature": 0.1,
                            "max_tokens": settings.llm_max_tokens}
    if json_mode:
        body["response_format"] = {"type": "json_object"}
    try:
        async with httpx.AsyncClient(timeout=timeout) as client:
            res = await client.post(
                f"{settings.llm_base_url.rstrip('/')}/chat/completions",
                headers={"Authorization": f"Bearer {settings.llm_api_key}"},
                json=body,
            )
    except httpx.HTTPError as exc:
        raise LLMError(f"The AI service is unreachable ({type(exc).__name__})") from exc
    if res.status_code != 200:
        try:
            detail = res.json()["error"]["message"]
        except (ValueError, KeyError, TypeError):
            detail = res.text[:200]
        raise LLMError(f"The AI service returned {res.status_code}: {detail}")
    try:
        return res.json()["choices"][0]["message"]["content"] or ""
    except (ValueError, KeyError, IndexError, TypeError) as exc:
        raise LLMError("The AI service returned an unexpected response") from exc


def cache_key(messages: list[dict[str, Any]], schema: type[BaseModel], model: str | None) -> str:
    """The same question (model, answer shape, every message) gets the same key."""
    raw = json.dumps({"model": model or settings.llm_model, "schema": schema.__name__, "messages": messages},
                     sort_keys=True, ensure_ascii=False)
    return CACHE_PREFIX + hashlib.sha256(raw.encode()).hexdigest()


async def chat_json[T: BaseModel](messages: list[dict[str, Any]], schema: type[T], *, model: str | None = None,
                                  cached: bool = False) -> T:
    """Ask for JSON and validate it. One retry with the validation error fed back.

    `cached`: an identical question asked before (same model, shape and messages) is answered from Redis, for a
    week, without calling the model: re-checking unchanged text costs nothing and gives the same answer. A cache
    that's down or holds something unreadable is simply skipped."""
    key = cache_key(messages, schema, model) if cached else None
    if key:
        try:
            hit = await redis.get(key)
            if hit:
                return schema.model_validate_json(hit)
        except Exception as exc:  # Redis down, or an answer from an older shape: ask the model
            log.info("llm cache: skipped (%s)", type(exc).__name__)
    result = await _chat_json(messages, schema, model=model)
    if key:
        try:
            await redis.set(key, result.model_dump_json(), ex=CACHE_TTL)
        except Exception as exc:
            log.info("llm cache: not stored (%s)", type(exc).__name__)
    return result


async def _chat_json[T: BaseModel](messages: list[dict[str, Any]], schema: type[T], *, model: str | None = None) -> T:
    # JSON mode needs the word "JSON" in the prompt on some providers (Qwen answers 400 otherwise).
    messages = [*messages, {"role": "system", "content": "Reply with JSON only."}]
    reply = await chat(messages, json_mode=True, model=model)
    for attempt in range(2):
        try:
            return schema.model_validate(json.loads(reply))
        except (ValueError, ValidationError) as exc:
            if attempt == 1:
                log.warning("llm: %s didn't fit (%s); reply began: %r", schema.__name__,
                            str(exc).splitlines()[0][:200], reply[:300])
                raise LLMError("The AI returned data in an unexpected format") from exc
            reply = await chat(
                [*messages, {"role": "assistant", "content": reply},
                 {"role": "user", "content": f"That JSON was invalid: {str(exc)[:500]}. Reply with corrected JSON only."}],
                json_mode=True, model=model,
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
