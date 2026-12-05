from collections.abc import AsyncIterable
from datetime import datetime
from typing import Annotated, Any
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from fastapi.sse import EventSourceResponse
from pydantic import BaseModel, Field

from app.api.dependencies import DbConn, StreamMember, Member
from app.core.errors import AppError
from app.modules.chat.repository import ChatRepository
from app.modules.chat.service import answer
from app.modules.contracts.service import from_json
from app.modules.copilot.service import session_proposals
from app.core.ratelimit import AI_CHAT, limited

router = APIRouter(tags=["chat"])

MAX_MESSAGES = 500


class ChatIn(BaseModel):
    message: Annotated[str, Field(min_length=1, max_length=4000)]
    contract_id: UUID | None = None
    # Continue this conversation (its contract scope wins); without it a new one starts.
    session_id: UUID | None = None


class ChatSessionOut(BaseModel):
    id: UUID
    contract_id: UUID | None
    contract_name: str | None
    title: str
    created_at: datetime
    updated_at: datetime


class ToolCallOut(BaseModel):
    name: str
    arguments: str


class ChatMessageOut(BaseModel):
    id: int
    role: str
    content: str
    tool_calls: list[ToolCallOut]
    error: str | None
    created_at: datetime


class ChatSessionDetail(ChatSessionOut):
    messages: list[ChatMessageOut]
    # FR-AI-13: the edits the assistant proposed in this conversation, oldest first, with what became of each.
    proposals: list[dict[str, Any]] = []


class ChatSessionRename(BaseModel):
    title: Annotated[str, Field(min_length=1, max_length=200)]


class DeletedOut(BaseModel):
    detail: str


@router.post("/chat/stream", response_class=EventSourceResponse, dependencies=[Depends(limited(AI_CHAT))])
async def chat_stream(data: ChatIn, user: StreamMember) -> AsyncIterable[dict[str, Any]]:
    """FR-AI-10: SSE of ChatEvent ({type: session|token|tool_call|error|done, ...}), one answer per request."""
    async for event in answer(user, data.message, data.contract_id, data.session_id):
        yield event


@router.get("/chat/sessions")
async def list_chat_sessions(user: Member, conn: DbConn,
                             limit: Annotated[int, Query(ge=1, le=100)] = 50) -> list[ChatSessionOut]:
    """The user's own conversations, most recently active first."""
    rows = await ChatRepository(conn).sessions(user.org_id, user.id, limit)
    return [ChatSessionOut(**vars(r)) for r in rows]


@router.get("/chat/sessions/{session_id}")
async def get_chat_session(session_id: UUID, user: Member, conn: DbConn) -> ChatSessionDetail:
    repo = ChatRepository(conn)
    session = await repo.session(user.org_id, user.id, session_id)
    if session is None:
        raise AppError(404, "Conversation not found")
    messages = [ChatMessageOut(id=m.id, role=m.role, content=m.content, error=m.error, created_at=m.created_at,
                               tool_calls=from_json(m.tool_calls) or [])
                for m in await repo.messages(user.org_id, session.id, MAX_MESSAGES)]
    return ChatSessionDetail(**vars(session), messages=messages,
                             proposals=await session_proposals(conn, session.id))


@router.patch("/chat/sessions/{session_id}")
async def rename_chat_session(session_id: UUID, data: ChatSessionRename, user: Member,
                              conn: DbConn) -> ChatSessionOut:
    title = " ".join(data.title.split())
    if not title:
        raise AppError(422, "Give the conversation a name")
    repo = ChatRepository(conn)
    if not await repo.rename_session(user.org_id, user.id, session_id, title):
        raise AppError(404, "Conversation not found")
    session = await repo.session(user.org_id, user.id, session_id)
    return ChatSessionOut(**vars(session))


@router.delete("/chat/sessions/{session_id}")
async def delete_chat_session(session_id: UUID, user: Member, conn: DbConn) -> DeletedOut:
    if not await ChatRepository(conn).delete_session(user.org_id, user.id, session_id):
        raise AppError(404, "Conversation not found")
    return DeletedOut(detail="deleted")
