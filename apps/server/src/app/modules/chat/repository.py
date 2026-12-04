import json
from typing import Any
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncConnection

from app.generated.db import models
from app.generated.db.chat import AddChatMessageParams, AsyncQuerier, GetChatSessionRow, ListChatSessionsRow


class ChatRepository:
    def __init__(self, conn: AsyncConnection):
        self.q = AsyncQuerier(conn)

    async def create_session(self, org_id: UUID, user_id: UUID, contract_id: UUID | None,
                             title: str) -> models.ChatSession | None:
        return await self.q.create_chat_session(org_id=org_id, user_id=user_id, contract_id=contract_id, title=title)

    async def sessions(self, org_id: UUID, user_id: UUID, limit: int) -> list[ListChatSessionsRow]:
        return [r async for r in self.q.list_chat_sessions(user_id=user_id, org_id=org_id, max_rows=limit)]

    async def session(self, org_id: UUID, user_id: UUID, session_id: UUID) -> GetChatSessionRow | None:
        return await self.q.get_chat_session(id=session_id, user_id=user_id, org_id=org_id)

    async def messages(self, session_id: UUID, limit: int) -> list[models.ChatMessage]:
        return [r async for r in self.q.list_chat_messages(session_id=session_id, max_rows=limit)]

    async def recent_messages(self, session_id: UUID, limit: int) -> list[models.ChatMessage]:
        return [r async for r in self.q.list_recent_chat_messages(session_id=session_id, max_rows=limit)]

    async def add_message(self, session_id: UUID, role: str, content: str, tool_calls: list[dict[str, Any]],
                          error: str | None) -> None:
        await self.q.add_chat_message(AddChatMessageParams(
            session_id=session_id, role=role, content=content,
            tool_calls=json.dumps(tool_calls, ensure_ascii=False), error=error))
        await self.q.touch_chat_session(id=session_id)

    async def rename_session(self, org_id: UUID, user_id: UUID, session_id: UUID, title: str) -> int:
        return await self.q.rename_chat_session(title=title, id=session_id, user_id=user_id, org_id=org_id)

    async def delete_session(self, org_id: UUID, user_id: UUID, session_id: UUID) -> int:
        return await self.q.delete_chat_session(id=session_id, user_id=user_id, org_id=org_id)
