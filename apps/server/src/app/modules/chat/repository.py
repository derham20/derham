import dataclasses
import json
from typing import Any, TypeVar
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncConnection

from app.core.crypto import OrgKeys, org_keys
from app.generated.db import models
from app.generated.db.chat import AddChatMessageParams, AsyncQuerier, GetChatSessionRow, ListChatSessionsRow


R = TypeVar("R")


def _open_title(keys: OrgKeys, row: R) -> R:
    return dataclasses.replace(row, title=keys.open(row.title, "chat_sessions.title"))  # type: ignore[attr-defined,type-var]


def _open_message(keys: OrgKeys, row: models.ChatMessage) -> models.ChatMessage:
    return dataclasses.replace(row, content=keys.open(row.content, "chat_messages.content") or "",
                               tool_calls=keys.open_json(row.tool_calls, "chat_messages.tool_calls"))


class ChatRepository:
    """Conversations are sealed at rest (core/crypto.py): their titles (a title is the first question), the
    messages and the tool calls (what was searched for)."""

    def __init__(self, conn: AsyncConnection):
        self.q = AsyncQuerier(conn)

    async def create_session(self, org_id: UUID, user_id: UUID, contract_id: UUID | None,
                             title: str) -> models.ChatSession | None:
        keys = await org_keys(org_id)
        row = await self.q.create_chat_session(org_id=org_id, user_id=user_id, contract_id=contract_id,
                                               title=keys.seal(title, "chat_sessions.title") or "")
        return _open_title(keys, row) if row else None

    async def sessions(self, org_id: UUID, user_id: UUID, limit: int) -> list[ListChatSessionsRow]:
        keys = await org_keys(org_id)
        return [_open_title(keys, r) async for r in self.q.list_chat_sessions(user_id=user_id, org_id=org_id,
                                                                              max_rows=limit)]

    async def session(self, org_id: UUID, user_id: UUID, session_id: UUID) -> GetChatSessionRow | None:
        row = await self.q.get_chat_session(id=session_id, user_id=user_id, org_id=org_id)
        return _open_title(await org_keys(org_id), row) if row else None

    async def messages(self, org_id: UUID, session_id: UUID, limit: int) -> list[models.ChatMessage]:
        keys = await org_keys(org_id)
        return [_open_message(keys, r) async for r in self.q.list_chat_messages(session_id=session_id, max_rows=limit)]

    async def recent_messages(self, org_id: UUID, session_id: UUID, limit: int) -> list[models.ChatMessage]:
        keys = await org_keys(org_id)
        return [_open_message(keys, r)
                async for r in self.q.list_recent_chat_messages(session_id=session_id, max_rows=limit)]

    async def add_message(self, org_id: UUID, session_id: UUID, role: str, content: str,
                          tool_calls: list[dict[str, Any]], error: str | None) -> None:
        keys = await org_keys(org_id)
        await self.q.add_chat_message(AddChatMessageParams(
            session_id=session_id, role=role, content=keys.seal(content, "chat_messages.content") or "",
            tool_calls=keys.seal_json(json.dumps(tool_calls, ensure_ascii=False), "chat_messages.tool_calls"),
            error=error))
        await self.q.touch_chat_session(id=session_id)

    async def rename_session(self, org_id: UUID, user_id: UUID, session_id: UUID, title: str) -> int:
        keys = await org_keys(org_id)
        return await self.q.rename_chat_session(title=keys.seal(title, "chat_sessions.title") or "", id=session_id,
                                                user_id=user_id, org_id=org_id)

    async def delete_session(self, org_id: UUID, user_id: UUID, session_id: UUID) -> int:
        return await self.q.delete_chat_session(id=session_id, user_id=user_id, org_id=org_id)
