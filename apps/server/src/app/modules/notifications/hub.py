"""Live delivery. Each server process LISTENs once on the Postgres channel and hands every announced notification
to its own open sockets for that user, so it works with any number of processes. Postgres delivers an announcement
only when the transaction that saved the notification commits."""

import asyncio
import contextlib
import json
import logging
from collections import defaultdict

import asyncpg
from fastapi import WebSocket

from app.core.config import settings

log = logging.getLogger(__name__)

CHANNEL = "derham_notifications"
HEALTH_CHECK_SECONDS = 30


class Hub:
    def __init__(self) -> None:
        self.sockets: dict[str, set[WebSocket]] = defaultdict(set)
        self._task: asyncio.Task | None = None
        self._ready: asyncio.Event | None = None

    def add(self, user_id: str, ws: WebSocket) -> None:
        self.sockets[user_id].add(ws)

    def remove(self, user_id: str, ws: WebSocket) -> None:
        self.sockets[user_id].discard(ws)
        if not self.sockets[user_id]:
            del self.sockets[user_id]

    async def ensure_listening(self) -> None:
        """Starts the listener on first use (tests and processes without sockets never open it)."""
        if self._task is None or self._task.done():
            self._ready = asyncio.Event()
            self._task = asyncio.create_task(self._listen(self._ready))
        assert self._ready is not None
        with contextlib.suppress(TimeoutError):
            await asyncio.wait_for(self._ready.wait(), timeout=10)

    async def stop(self) -> None:
        if self._task and not self._task.done():
            self._task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await self._task

    async def _listen(self, ready: asyncio.Event) -> None:
        dsn = settings.database_url.replace("+asyncpg", "")
        while True:
            conn = None
            try:
                conn = await asyncpg.connect(dsn)
                await conn.add_listener(CHANNEL, self._on_announce)
                ready.set()
                while True:  # a cheap query notices a dead connection, so we reconnect instead of going deaf
                    await asyncio.sleep(HEALTH_CHECK_SECONDS)
                    await conn.fetchval("SELECT 1")
            except asyncio.CancelledError:
                raise
            except Exception:  # noqa: BLE001 — keep listening whatever happens to the connection
                log.exception("notification listener lost its connection; reconnecting")
                await asyncio.sleep(2)
            finally:
                if conn is not None and not conn.is_closed():
                    with contextlib.suppress(Exception):
                        await conn.close()

    def _on_announce(self, _conn: object, _pid: int, _channel: str, payload: str) -> None:
        try:
            message = json.loads(payload)
        except ValueError:
            return
        for ws in list(self.sockets.get(message.get("user_id", ""), ())):
            asyncio.create_task(self._send(ws, message["notification"]))

    async def _send(self, ws: WebSocket, notification: dict) -> None:
        with contextlib.suppress(Exception):  # a socket closing mid-send is cleaned up by its own handler
            await ws.send_json({"type": "notification", "notification": notification})


hub = Hub()
