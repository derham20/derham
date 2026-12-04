"""OpenAI-compatible chat client (Qwen/DashScope, OpenAI, Groq, Ollama...), configured from .env."""

import json
from typing import Any

import httpx
from pydantic import BaseModel, ValidationError

from app.core.config import settings


class LLMError(Exception):
    """The model was unreachable or returned something unusable. Message is safe to show users."""


async def chat(messages: list[dict[str, Any]], *, json_mode: bool = False, timeout: float = 240) -> str:
    if not (settings.llm_base_url and settings.llm_api_key and settings.llm_model):
        raise LLMError("No LLM is configured (set LLM_BASE_URL, LLM_API_KEY and LLM_MODEL in .env)")
    body: dict[str, Any] = {"model": settings.llm_model, "messages": messages, "temperature": 0.1}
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


async def chat_json[T: BaseModel](messages: list[dict[str, Any]], schema: type[T]) -> T:
    """Ask for JSON and validate it. One retry with the validation error fed back."""
    # JSON mode needs the word "JSON" in the prompt on some providers (Qwen answers 400 otherwise).
    messages = [*messages, {"role": "system", "content": "Reply with JSON only."}]
    reply = await chat(messages, json_mode=True)
    for attempt in range(2):
        try:
            return schema.model_validate(json.loads(reply))
        except (ValueError, ValidationError) as exc:
            if attempt == 1:
                raise LLMError("The AI returned data in an unexpected format") from exc
            reply = await chat(
                [*messages, {"role": "assistant", "content": reply},
                 {"role": "user", "content": f"That JSON was invalid: {str(exc)[:500]}. Reply with corrected JSON only."}],
                json_mode=True,
            )
    raise AssertionError("unreachable")
