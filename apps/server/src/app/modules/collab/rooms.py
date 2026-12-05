"""Live co-editing rooms (FR-COL-02): one per contract that someone has open, holding the shared Yjs document.

Every edit is relayed to the others at once, but saved in batches: a room saves when everyone has paused for
IDLE_SECONDS, after MAX_SECONDS of continuous editing, when the last person leaves, and when the server stops.
Each batch becomes one or more changes (see sections.plan_changes): a contract version and a `contract.edited`
activity entry each, never one per keystroke. Each change re-runs the analysis, after the running one if any.

shortcut: rooms live in this process's memory, which holds while the server runs one worker (`fastapi run`).
Several workers would need the rooms shared (e.g. through Redis) or the contract's connections routed to one worker.
"""

import asyncio
import logging
import time
from dataclasses import dataclass, field
from typing import Any
from uuid import UUID

from fastapi import WebSocket
from pycrdt import (
    Awareness,
    Doc,
    XmlElement,
    XmlFragment,
    XmlText,
    YMessageType,
    YSyncMessageType,
    create_awareness_message,
    create_sync_message,
    create_update_message,
    handle_sync_message,
    read_message,
)

from app.api.dependencies import OrgUser
from app.core.database import engine
from app.modules.collab.sections import Change, compose_docs, plan_changes, restyled_sections, touched_sections
from app.modules.documents import richdoc, ydoc
from app.modules.contracts.repository import ContractRepository
from app.modules.contracts.service import ContractService, from_json

log = logging.getLogger(__name__)

IDLE_SECONDS = 45.0  # a pause this long ends a batch of edits
MAX_SECONDS = 600.0  # a batch never runs longer than this
TICK_SECONDS = 2.0  # how often a room checks whether to save
READ_ONLY = {"approved", "signed"}  # FR-WF-01: approval completes a contract: its text is settled
# FR-AI-13: how the assistant types an accepted edit into the live document. At most this many steps each way,
# STEP_SECONDS apart, so any edit takes a second or two to watch, however long it is.
TYPE_STEPS, ERASE_STEPS, STEP_SECONDS = 40, 10, 0.035


def _text_of(text: XmlText) -> str:
    return "".join(chunk for chunk, _ in text.diff() if isinstance(chunk, str))


def _find_text(node: XmlFragment | XmlElement, words: str) -> tuple[XmlText, int] | None:
    """The text node holding `words` (formatting runs and all), and where they start in it."""
    for child in node.children:
        if isinstance(child, XmlText):
            at = _text_of(child).find(words)
            if at >= 0:
                return child, at
        elif isinstance(child, XmlElement) and (found := _find_text(child, words)):
            return found
    return None


def _attrs_at(text: XmlText, index: int) -> dict[str, Any] | None:
    """The formatting of the character at `index`, so typed text looks like the words it replaces."""
    pos = 0
    for chunk, attrs in text.diff():
        if isinstance(chunk, str):
            if index < pos + len(chunk):
                return attrs
            pos += len(chunk)
    return None


def _pieces(text: str, steps: int) -> list[str]:
    """`text` in at most `steps` pieces, cut after spaces where possible so it appears word by word."""
    if not text:
        return []
    size = max(1, -(-len(text) // steps))
    pieces, start = [], 0
    while start < len(text):
        end = min(len(text), start + size)
        space = text.find(" ", end)
        end = space + 1 if 0 <= space < start + size * 2 else end
        pieces.append(text[start:end])
        start = end
    return pieces


@dataclass(eq=False)
class Peer:
    """One open connection: a person can have several (tabs)."""

    ws: WebSocket
    user: OrgUser
    awareness_ids: set[int] = field(default_factory=set)  # the Yjs client ids it announced presence for

    async def send(self, message: bytes) -> None:
        try:
            await self.ws.send_bytes(message)
        except Exception:  # gone: its own receive loop ends and it leaves the room
            pass


def _read_var_uint(data: bytes, pos: int) -> tuple[int, int]:
    value = shift = 0
    while True:
        byte = data[pos]
        pos += 1
        value |= (byte & 0x7F) << shift
        shift += 7
        if byte < 0x80:
            return value, pos


def awareness_client_ids(update: bytes) -> set[int]:
    """The Yjs client ids an awareness update is about: [count, then per client: id, clock, state as a string]."""
    ids = set()
    count, pos = _read_var_uint(update, 0)
    for _ in range(count):
        client_id, pos = _read_var_uint(update, pos)
        _, pos = _read_var_uint(update, pos)  # clock
        length, pos = _read_var_uint(update, pos)
        pos += length  # state
        ids.add(client_id)
    return ids


def _headings(clauses: Any) -> list[str]:
    return [c.get("heading") or "" for c in (from_json(clauses) or [])]


class Room:
    def __init__(self, contract_id: UUID, org_id: UUID, document: richdoc.Node, version: int, status: str,
                 clauses: Any):
        self.contract_id, self.org_id = contract_id, org_id
        # The formatted document, shared: the editor's collaboration reads and writes this fragment.
        self.doc = Doc()
        self.fragment = self.doc.get(ydoc.FIELD, type=XmlFragment)
        with self.doc.transaction():
            ydoc.write(self.fragment, document)
        self.awareness = Awareness(self.doc)
        self.peers: set[Peer] = set()
        self.saved_doc = ydoc.read(self.fragment)
        self.saved_content = richdoc.to_text(self.saved_doc)
        # The document and its text now: what each edit is compared with.
        self.current_doc, self.current_text = self.saved_doc, self.saved_content
        self.version, self.status = version, status
        self.clause_headings = _headings(clauses)
        # The batch being edited: each editor (in the order they started) and the sections they touched.
        self.edits: dict[UUID, set[str]] = {}
        self.editors: dict[UUID, OrgUser] = {}
        self.first_edit_at: float | None = None
        self.last_edit_at = 0.0
        self.analysis_due: OrgUser | None = None  # a change waits for the running analysis to finish
        self.flushing = asyncio.Lock()
        self.typing = asyncio.Lock()  # one assistant edit at a time
        self.ticker: asyncio.Task[None] | None = None

    # --- the Yjs protocol ---

    async def welcome(self, peer: Peer) -> None:
        """Asks the newcomer for what it has (it then asks for ours), and shows who is already here."""
        await peer.send(create_sync_message(self.doc))
        if others := [cid for cid in self.awareness.states if cid not in peer.awareness_ids]:
            await peer.send(create_awareness_message(self.awareness.encode_awareness_update(others)))

    async def receive(self, peer: Peer, message: bytes) -> None:
        if len(message) < 2:
            return
        if message[0] == YMessageType.SYNC:
            body = message[1:]
            if body[0] == YSyncMessageType.SYNC_STEP1:
                if reply := handle_sync_message(body, self.doc):
                    await peer.send(reply)
            elif body[0] in (YSyncMessageType.SYNC_STEP2, YSyncMessageType.SYNC_UPDATE):
                await self._apply(peer, read_message(body[1:]))
        elif message[0] == YMessageType.AWARENESS:
            update = read_message(message[1:])
            peer.awareness_ids |= awareness_client_ids(update)
            self.awareness.apply_awareness_update(update, peer)
            await self.broadcast(message, exclude=peer)

    async def _apply(self, peer: Peer, update: bytes) -> None:
        if update == b"\x00\x00":  # empty
            return
        if self.status in READ_ONLY:
            return  # dropped: the client's copy is corrected when it reconnects
        before_doc, before = self.current_doc, self.current_text
        self.doc.apply_update(update)
        self.current_doc = ydoc.read(self.fragment)
        self.current_text = after = richdoc.to_text(self.current_doc)
        await self.broadcast(create_update_message(update), exclude=peer)
        if before != after:
            self._record(peer.user, touched_sections(before, after, self.clause_headings))
        elif self.current_doc != before_doc:  # only the look changed (a colour, a font, an alignment)
            self._record(peer.user, restyled_sections(before_doc, self.current_doc, self.clause_headings))

    async def broadcast(self, message: bytes, exclude: Peer | None = None) -> None:
        await asyncio.gather(*(p.send(message) for p in self.peers if p is not exclude))

    def _record(self, user: OrgUser, sections: set[str]) -> None:
        now = time.monotonic()
        self.edits.setdefault(user.id, set()).update(sections)
        self.editors[user.id] = user
        if self.first_edit_at is None:
            self.first_edit_at = now
        self.last_edit_at = now

    async def remove(self, peer: Peer) -> None:
        """Takes the peer out, and its presence (cursor, name) off everyone else's screen."""
        self.peers.discard(peer)
        ids = [cid for cid in peer.awareness_ids if cid in self.awareness.states]
        if ids:
            self.awareness.remove_awareness_states(ids, peer)
            await self.broadcast(create_awareness_message(self.awareness.encode_awareness_update(ids)))

    # --- saving ---

    def due(self) -> bool:
        if not self.edits:
            return False
        now = time.monotonic()
        return now - self.last_edit_at >= IDLE_SECONDS or now - (self.first_edit_at or now) >= MAX_SECONDS

    async def flush(self) -> None:
        """Saves the batch of edits as changes. A failed save keeps the batch, to try again on the next tick."""
        async with self.flushing:
            if not self.edits:
                return
            edits, editors, first = self.edits, self.editors, self.first_edit_at
            self.edits, self.editors, self.first_edit_at = {}, {}, None  # edits from now on start the next batch
            current = ydoc.read(self.fragment)
            text = richdoc.to_text(current)
            changes = plan_changes(self.saved_content, text, edits, self.clause_headings)
            docs = compose_docs(self.saved_doc, current, changes, self.clause_headings)
            if docs is not None and not changes and current != self.saved_doc:
                docs = None  # only the look changed: no text to split by
            if docs is None:  # the blocks don't split by section like the text: one co-authored change
                changes = [Change(list(edits), text, sorted(set().union(*edits.values())))]
                docs = [current]
            for i, (change, document) in enumerate(zip(changes, docs)):
                author = editors[change.author_ids[0]]
                try:
                    async with engine.begin() as conn:
                        saved = await ContractService(ContractRepository(conn)).save_live_change(
                            author, self.contract_id, document, change.author_ids[1:], change.sections)
                except Exception:
                    log.exception("Couldn't save a live change to contract %s; trying again", self.contract_id)
                    self._keep(changes[i:], edits, editors, first)
                    return
                if saved is None:  # the contract was deleted
                    return
                row, _ = saved
                self.saved_doc = richdoc.doc_of(row.content_doc, row.content)
                self.saved_content, self.version = row.content, row.version
                self.clause_headings = _headings(row.clauses) or self.clause_headings
                self.analysis_due = author
            await self.start_analysis()

    def _keep(self, unsaved: list[Change], edits: dict[UUID, set[str]], editors: dict[UUID, OrgUser],
              first: float | None) -> None:
        """Puts the unsaved part of a batch back, ahead of any edits made since; the next save re-plans it all."""
        merged = {u: set(edits[u]) for change in unsaved for u in change.author_ids}
        for user_id, sections in self.edits.items():
            merged[user_id] = merged.get(user_id, set()) | sections
        self.edits = merged
        self.editors = {**{u: editors[u] for u in merged if u in editors}, **self.editors}
        self.first_edit_at = first

    async def start_analysis(self) -> None:
        """Re-runs extraction and compliance for the latest change, unless one is running (then next tick)."""
        if self.analysis_due is None:
            return
        try:
            async with engine.begin() as conn:
                started = await ContractService(ContractRepository(conn)).start_analysis(
                    self.analysis_due, self.contract_id)
        except Exception:
            log.exception("Couldn't start the analysis of contract %s", self.contract_id)
            started = False
        if started:
            self.analysis_due = None

    async def text_saved(self, document: richdoc.Node, version: int) -> None:
        """A save outside the room (the REST API): everyone's document becomes it, and the batch is over."""
        document = richdoc.normalize(document)
        if document != ydoc.read(self.fragment):
            state = self.doc.get_state()
            with self.doc.transaction():
                ydoc.write(self.fragment, document)
            await self.broadcast(create_update_message(self.doc.get_update(state)))
        self.saved_doc, self.saved_content = document, richdoc.to_text(document)
        self.current_doc, self.current_text, self.version = document, self.saved_content, version
        self.edits, self.editors, self.first_edit_at = {}, {}, None

    # --- the assistant typing an accepted edit (FR-AI-13) ---

    async def type_edit(self, user: OrgUser, kind: str, target: str, new_text: str) -> bool:
        """Types an accepted edit into the shared document as everyone watches: the old words are erased, the new
        ones appear word by word. Then it is saved at once as a change by `user` (who accepted it).

        Words that can't be typed in place (they span paragraphs) are changed in one step instead, on the live
        document so nobody's unsaved typing is lost. False when the edit can't be made: the text changed since."""
        if self.status in READ_ONLY:
            return False
        from app.modules.copilot.edits import apply_edit, plain  # avoids an import cycle

        words, typed = plain(target), plain(new_text)
        async with self.typing:
            before = self.current_text
            fallback = apply_edit(self.current_doc, kind, target, new_text)  # type: ignore[arg-type]
            spot = _find_text(self.fragment, words) if words else None
            if spot and kind in ("replace", "delete"):
                text, at = spot
                attrs = _attrs_at(text, at)
                end = at + len(words)
                for piece in reversed(_pieces(words, ERASE_STEPS)):  # erased from the end, like backspacing
                    await self._step(lambda n=len(piece): text.__delitem__(slice(end - n, end)))
                    end -= len(piece)
                await self._type(text, at, typed if kind == "replace" else "", attrs)
            elif kind == "insert" and words and (index := self._block_index(words)) is not None:
                for offset, paragraph in enumerate(p.strip() for p in typed.split("\n\n") if p.strip()):
                    element: list[XmlText] = []
                    await self._step(lambda i=index + 1 + offset: element.append(
                        self.fragment.children.insert(i, XmlElement("paragraph", {})).children.append(XmlText())))
                    await self._type(element[0], 0, paragraph, None)
            elif fallback is not None:
                await self._step(lambda: ydoc.write(self.fragment, richdoc.normalize(fallback)))
            else:
                return False
            self.current_doc = ydoc.read(self.fragment)
            self.current_text = after = richdoc.to_text(self.current_doc)
            if after == before:
                return False
            self._record(user, touched_sections(before, after, self.clause_headings))
        await self.flush()
        return True

    def _block_index(self, words: str) -> int | None:
        """Which top-level block holds `words`: a new paragraph goes right after it."""
        for index, child in enumerate(self.fragment.children):
            if isinstance(child, XmlElement) and _find_text(child, words):
                return index
            if isinstance(child, XmlText) and words in _text_of(child):
                return index
        return None

    async def _type(self, text: XmlText, at: int, words: str, attrs: dict[str, Any] | None) -> None:
        for piece in _pieces(words, TYPE_STEPS):
            await self._step(lambda p=piece, i=at: text.insert(i, p, attrs))
            at += len(piece)

    async def _step(self, change: Any) -> None:
        """One visible step: the change, sent to everyone, then a short pause."""
        state = self.doc.get_state()
        with self.doc.transaction():
            change()
        await self.broadcast(create_update_message(self.doc.get_update(state)))
        await asyncio.sleep(STEP_SECONDS)

    async def tick(self) -> None:
        if self.due():
            await self.flush()
        elif self.analysis_due is not None:
            await self.start_analysis()


class Rooms:
    """The open rooms, by contract. No lock is needed: each step that reads and changes it never awaits."""

    def __init__(self) -> None:
        self._rooms: dict[UUID, Room] = {}

    def get(self, contract_id: UUID) -> Room | None:
        return self._rooms.get(contract_id)

    async def join(self, contract_id: UUID, user: OrgUser, peer: Peer) -> Room | None:
        """The contract's room with the peer in it; None when the contract isn't in the user's organisation."""
        room = self._rooms.get(contract_id)
        if room is None:
            async with engine.connect() as conn:
                row = await ContractRepository(conn).get(contract_id, user.org_id)
            if row is None:
                return None
            room = self._rooms.get(contract_id)  # someone else may have opened it meanwhile
            if room is None:
                room = Room(contract_id, row.org_id, richdoc.doc_of(row.content_doc, row.content), row.version,
                            row.status, row.clauses)
                room.ticker = asyncio.create_task(self._run(room))
                self._rooms[contract_id] = room
        if room.org_id != user.org_id:
            return None
        room.peers.add(peer)
        return room

    async def leave(self, room: Room, peer: Peer) -> None:
        await room.remove(peer)
        if not room.peers:
            await room.flush()
            self._close_if_idle(room)

    def _close_if_idle(self, room: Room) -> None:
        if not room.peers and not room.edits and room.analysis_due is None and self._rooms.get(room.contract_id) is room:
            del self._rooms[room.contract_id]
            if room.ticker and room.ticker is not asyncio.current_task():
                room.ticker.cancel()

    async def _run(self, room: Room) -> None:
        while self._rooms.get(room.contract_id) is room:
            await asyncio.sleep(TICK_SECONDS)
            try:
                await room.tick()
            except Exception:
                log.exception("Live editing room for contract %s", room.contract_id)
            self._close_if_idle(room)

    async def text_saved(self, contract_id: UUID, document: richdoc.Node, version: int) -> None:
        if room := self._rooms.get(contract_id):
            await room.text_saved(document, version)

    async def flush_all(self) -> None:
        """On shutdown: nothing typed is lost."""
        for room in list(self._rooms.values()):
            await room.flush()
            if room.ticker:
                room.ticker.cancel()
        self._rooms.clear()


rooms = Rooms()
