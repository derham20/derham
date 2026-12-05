"""Rate limiting: how many requests a caller may make in a window, counted in Redis (shared by every server process).

- Every API request counts against a general limit per caller (its session, or its address when signed out).
- Sensitive or costly endpoints add their own, tighter rule (`limited(...)` as a route dependency): sign-in, sign-up,
  password changes and invitations (abuse), the AI (each call costs money and minutes).
- Over a limit: 429 with Retry-After (seconds). If Redis is down the request goes through: a limiter must never take
  the app down with it.

Fixed windows (one counter per rule, caller and window, expiring with it): simple and cheap; a caller can at most
double a limit across a window boundary, which is fine for abuse and cost control.

The caller's address: behind proxies (ngrok, then nginx in production) the connection comes from the last proxy, and
the first X-Forwarded-For entry can be forged by the caller. TRUSTED_PROXY_HOPS says how many proxies append to it:
the address taken is that many entries from the end (0, the default, trusts no header).
"""

import hashlib
import logging
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import Any, Literal

from fastapi import Request
from starlette.types import ASGIApp, Receive, Scope, Send

from app.core.config import settings
from app.core.errors import AppError, error_response
from app.core.redis import redis

log = logging.getLogger(__name__)


@dataclass(frozen=True)
class Rule:
    name: str
    limit: int
    window: int  # seconds


# The limits (requests per window).
API = Rule("api", 600, 60)  # every request, per caller
LOGIN = Rule("login", 30, 15 * 60)  # per address, whatever the email (spraying); auth/service.py also limits per email
REGISTER = Rule("register", 10, 3600)  # per address
PASSWORD = Rule("password", 10, 15 * 60)
INVITE = Rule("invite", 30, 3600)  # each one sends an email
AI_CHAT = Rule("ai-chat", 30, 10 * 60)
AI_ANALYSIS = Rule("ai-analysis", 60, 3600)  # extraction, compliance checks, redrafts, policy discovery
UPLOAD = Rule("upload", 60, 3600)


class RateLimited(AppError):
    def __init__(self, retry_after: int):
        super().__init__(429, f"Too many requests. Try again in {retry_after} seconds.", {"retry_after": retry_after})
        self.retry_after = retry_after


def client_ip(request: Request | Scope) -> str:
    """The caller's address, trusting X-Forwarded-For only as far as TRUSTED_PROXY_HOPS says."""
    scope = request.scope if isinstance(request, Request) else request
    hops = settings.trusted_proxy_hops
    if hops > 0:
        headers = dict(scope.get("headers") or [])
        forwarded = [p.strip() for p in headers.get(b"x-forwarded-for", b"").decode("latin-1").split(",") if p.strip()]
        if len(forwarded) >= hops:
            return forwarded[-hops]
    client = scope.get("client")
    return client[0] if client else "unknown"


def _session(scope: Scope) -> str | None:
    """A caller signed in: a hash of its session cookie (never the token itself)."""
    for name, value in scope.get("headers") or []:
        if name == b"cookie":
            for part in value.decode("latin-1").split(";"):
                key, _, token = part.strip().partition("=")
                if key == settings.session_cookie and token:
                    return hashlib.sha256(token.encode()).hexdigest()[:32]
    return None


def caller(scope: Scope, by: Literal["user", "ip"] = "user") -> str:
    if by == "user" and (session := _session(scope)):
        return f"s:{session}"
    return f"ip:{client_ip(scope)}"


async def hit(rule: Rule, who: str) -> int | None:
    """Counts one request; the seconds to wait when over the limit, else None."""
    if not settings.rate_limit_enabled:
        return None
    now = time.time()
    window = int(now // rule.window)
    key = f"rl:{rule.name}:{who}:{window}"
    try:
        async with redis.pipeline(transaction=True) as pipe:
            count, _ = await pipe.incr(key).expire(key, rule.window + 1).execute()
    except Exception as exc:  # noqa: BLE001 — Redis down: let it through
        log.warning("rate limit: not counted (%s)", type(exc).__name__)
        return None
    if count > rule.limit:
        return max(1, int((window + 1) * rule.window - now))
    return None


def limited(rule: Rule, by: Literal["user", "ip"] = "user") -> Callable[[Request], Awaitable[None]]:
    """A route dependency: this rule, per signed-in caller ("user") or per address ("ip")."""

    async def dependency(request: Request) -> None:
        if wait := await hit(rule, caller(request.scope, by)):
            raise RateLimited(wait)

    return dependency


class RateLimitMiddleware:
    """The general limit on every HTTP request (not health checks, not CORS preflights)."""

    SKIP = ("/health",)

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or scope.get("method") == "OPTIONS" or scope["path"].startswith(self.SKIP):
            return await self.app(scope, receive, send)
        if wait := await hit(API, caller(scope)):
            response = error_response(429, f"Too many requests. Try again in {wait} seconds.", {"retry_after": wait})
            response.headers["Retry-After"] = str(wait)
            return await response(scope, receive, send)
        return await self.app(scope, receive, send)


def retry_after_header(exc: Any) -> dict[str, str]:
    return {"Retry-After": str(exc.retry_after)} if isinstance(exc, RateLimited) else {}
