"""The AI client under the provider's rate limits: backs off on 429 and temporary 5xx (honouring Retry-After), gives
up after LLM_RETRIES, and never runs more than LLM_MAX_CONCURRENCY calls at once."""

import asyncio

import httpx
import pytest

from app.core import llm
from app.core.config import settings


@pytest.fixture
def provider(monkeypatch):
    """A fake provider answering from a script of (status, headers) then 200; records the waits."""
    monkeypatch.setattr(settings, "llm_base_url", "https://ai.example")
    monkeypatch.setattr(settings, "llm_api_key", "test-key")
    monkeypatch.setattr(settings, "llm_model", "test-model")
    state = {"script": [], "calls": 0, "waits": [], "in_flight": 0, "max_in_flight": 0, "delay": 0.0}

    async def post(self, url, **kwargs):
        state["calls"] += 1
        state["in_flight"] += 1
        state["max_in_flight"] = max(state["max_in_flight"], state["in_flight"])
        try:
            if state["delay"]:
                await asyncio.sleep(state["delay"])
            status, headers = state["script"].pop(0) if state["script"] else (200, {})
            body = {"choices": [{"message": {"content": "ok"}, "finish_reason": "stop"}]} if status == 200 \
                else {"error": {"message": "Rate limit reached"}}
            return httpx.Response(status, json=body, headers=headers, request=httpx.Request("POST", url))
        finally:
            state["in_flight"] -= 1

    real_sleep = asyncio.sleep

    async def sleep(seconds):
        state["waits"].append(seconds)
        await real_sleep(0)

    monkeypatch.setattr(httpx.AsyncClient, "post", post)
    monkeypatch.setattr(llm.asyncio, "sleep", sleep)
    return state


def ask():
    return asyncio.run(llm.chat([{"role": "user", "content": "hi"}]))


def test_a_rate_limit_is_waited_out_as_the_provider_asks(provider):
    provider["script"] = [(429, {"retry-after": "7"}), (503, {})]
    assert ask() == "ok" and provider["calls"] == 3
    assert provider["waits"][0] == 7.0  # Retry-After honoured
    assert 4.0 <= provider["waits"][1] <= 5.0  # then backoff: 2 ** 2 plus jitter


def test_it_gives_up_after_the_retries(provider, monkeypatch):
    monkeypatch.setattr(settings, "llm_retries", 2)
    provider["script"] = [(429, {})] * 5
    with pytest.raises(llm.LLMError, match="429"):
        ask()
    assert provider["calls"] == 3  # the first try and two retries


def test_errors_that_wont_change_are_not_retried(provider):
    provider["script"] = [(400, {})]
    with pytest.raises(llm.LLMError, match="400"):
        ask()
    assert provider["calls"] == 1


def test_concurrent_calls_are_capped(provider, monkeypatch):
    monkeypatch.setattr(settings, "llm_max_concurrency", 3)
    provider["delay"] = 0.02

    async def many():
        llm._semaphores.clear()
        return await asyncio.gather(*(llm.chat([{"role": "user", "content": str(i)}]) for i in range(12)))

    assert asyncio.run(many()) == ["ok"] * 12
    assert provider["max_in_flight"] == 3
