"""Rate limiting (core/ratelimit.py): limits per caller, 429 with Retry-After, the real address behind proxies, and
never taking the app down when Redis is."""

import pytest
from starlette.requests import Request

from app.core import ratelimit
from app.core.config import settings
from app.core.ratelimit import Rule, client_ip
from helpers import signup


@pytest.fixture
def limits_on(monkeypatch):
    monkeypatch.setattr(settings, "rate_limit_enabled", True)


def test_the_general_limit_answers_429_with_retry_after(client, limits_on, monkeypatch):
    monkeypatch.setattr(ratelimit, "API", Rule("api", 5, 60))
    statuses = [client.get("/auth/me").status_code for _ in range(7)]
    assert statuses[:5] == [401] * 5 and statuses[5:] == [429, 429]
    blocked = client.get("/auth/me")
    assert blocked.status_code == 429 and 1 <= int(blocked.headers["Retry-After"]) <= 60
    assert blocked.json()["error"]["code"] == 429
    assert client.get("/health").status_code != 429  # health checks aren't counted


def test_each_signed_in_user_has_their_own_budget(client, limits_on, monkeypatch):
    signup(client)
    monkeypatch.setattr(ratelimit, "API", Rule("api", 3, 60))
    assert [client.get("/auth/me").status_code for _ in range(4)][-1] == 429
    client.cookies.clear()  # another caller (signed out): counted apart
    assert client.get("/auth/me").status_code == 401


def test_signing_in_with_many_emails_from_one_address_is_stopped(client, limits_on):
    statuses = [client.post("/auth/login", json={"email": f"user{i}@acme.dz", "password": "wrong-password"}).status_code
                for i in range(31)]
    assert statuses[:30] == [401] * 30 and statuses[30] == 429  # 30 per 15 min per address, whatever the email


def test_a_forged_forwarded_header_does_not_change_the_address(client, limits_on, monkeypatch):
    monkeypatch.setattr(ratelimit, "API", Rule("api", 3, 60))
    statuses = [client.get("/auth/me", headers={"X-Forwarded-For": f"10.0.0.{i}"}).status_code for i in range(4)]
    assert statuses[-1] == 429  # no proxy trusted: every request counts as the same caller


def scope_with(forwarded: str) -> Request:
    return Request({"type": "http", "client": ("172.18.0.5", 4000),
                    "headers": [(b"x-forwarded-for", forwarded.encode())]})


def test_behind_two_proxies_the_address_is_the_one_ngrok_saw(monkeypatch):
    monkeypatch.setattr(settings, "trusted_proxy_hops", 2)
    # the caller forged "1.2.3.4"; ngrok appended the real address; nginx appended ngrok's
    assert client_ip(scope_with("1.2.3.4, 41.100.7.9, 172.18.0.3")) == "41.100.7.9"
    monkeypatch.setattr(settings, "trusted_proxy_hops", 0)
    assert client_ip(scope_with("1.2.3.4, 41.100.7.9, 172.18.0.3")) == "172.18.0.5"  # no header trusted


def test_requests_go_through_when_redis_is_down(client, limits_on, monkeypatch):
    class Down:
        def pipeline(self, *args, **kwargs):
            raise ConnectionError("redis is down")

    monkeypatch.setattr(ratelimit, "API", Rule("api", 1, 60))
    monkeypatch.setattr(ratelimit, "redis", Down())
    assert [client.get("/auth/me").status_code for _ in range(3)] == [401, 401, 401]
