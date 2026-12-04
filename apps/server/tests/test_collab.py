"""Live co-editing (FR-COL-02): the Yjs WebSocket, batched changes in the activity log, and the home feed."""

import time
import uuid

import pytest
from pycrdt import (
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
)
from starlette.websockets import WebSocketDisconnect

from app.modules.collab import rooms as rooms_module
from app.modules.collab.sections import plan_changes, split_sections, touched_sections
from app.modules.contracts.service import ContractService
from app.modules.documents import richdoc, ydoc
from helpers import create_contract, signup

CONTRACT = "# Payment\n\nThe buyer pays in 60 days.\n\n# Delivery\n\nDelivery within 10 days.\n"
A, B, C = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()


# --- sections ---------------------------------------------------------------------------------------------------

def test_sections_start_at_markdown_and_clause_headings():
    text = "Between the parties.\n# Payment\nPay.\nArticle 2 - Delivery\nDeliver.\n# Payment\nAgain.\n"
    sections = split_sections(text, ["Article 2 - Delivery"])
    assert [s.key for s in sections] == ["Preamble", "Payment", "Article 2 - Delivery", "Payment (2)"]
    assert "".join(text[s.start:s.end] for s in sections) == text


def test_an_edit_touches_the_sections_it_changes():
    after = CONTRACT.replace("60 days", "30 days")
    assert touched_sections(CONTRACT, after, []) == {"Payment"}
    both = after.replace("10 days", "5 days")
    assert touched_sections(CONTRACT, both, []) == {"Payment", "Delivery"}
    assert touched_sections(CONTRACT, CONTRACT + "Signed.\n", []) == {"Delivery"}  # typed at the end
    assert touched_sections(CONTRACT, CONTRACT, []) == set()


def test_edits_in_different_sections_are_separate_changes():
    current = CONTRACT.replace("60 days", "30 days").replace("10 days", "5 days")
    changes = plan_changes(CONTRACT, current, {A: {"Payment"}, B: {"Delivery"}}, [])
    assert [(c.author_ids, c.sections) for c in changes] == [([A], ["Payment"]), ([B], ["Delivery"])]
    assert "30 days" in changes[0].content and "10 days" in changes[0].content  # only A's section
    assert changes[1].content == current


def test_edits_in_the_same_section_are_one_co_authored_change():
    current = CONTRACT.replace("60 days", "30 days").replace("The buyer", "The client")
    changes = plan_changes(CONTRACT, current, {A: {"Payment"}, B: {"Payment"}}, [])
    assert [(c.author_ids, c.content) for c in changes] == [([A, B], current)]
    # Grouping is transitive: A and C share nothing, but both share a section with B.
    changes = plan_changes(CONTRACT, current, {A: {"Payment"}, B: {"Payment", "Delivery"}, C: {"Delivery"}}, [])
    assert [c.author_ids for c in changes] == [[A, B, C]]


def test_a_new_heading_makes_one_co_authored_change():
    current = CONTRACT.replace("# Delivery", "# Shipping").replace("60 days", "30 days")
    changes = plan_changes(CONTRACT, current, {A: {"Payment"}, B: {"Delivery", "Shipping"}}, [])
    assert [(c.author_ids, c.content) for c in changes] == [([A, B], current)]


# --- the WebSocket ------------------------------------------------------------------------------------------------

def text_runs(node):
    """Every XmlText in the shared document, in order (where an editor types)."""
    for child in node.children:
        if isinstance(child, XmlText):
            yield child
        elif isinstance(child, XmlElement):
            yield from text_runs(child)


class Editor:
    """A Yjs client editing the formatted document like the browser's editor: syncs, types, restyles, and
    applies what the others do."""

    def __init__(self, ws):
        self.ws, self.doc = ws, Doc()
        self.fragment = self.doc.get(ydoc.FIELD, type=XmlFragment)
        ws.send_bytes(create_sync_message(self.doc))
        while self.handle(ws.receive_bytes()) != YSyncMessageType.SYNC_STEP2:
            pass

    def handle(self, message: bytes):
        if message[0] != YMessageType.SYNC:
            return None
        if reply := handle_sync_message(message[1:], self.doc):
            self.ws.send_bytes(reply)
        return message[1]

    @property
    def text(self) -> str:
        return richdoc.to_text(ydoc.read(self.fragment))

    def _run_with(self, old: str):
        for run in text_runs(self.fragment):
            plain = "".join(chunk for chunk, _ in run.diff())
            if old in plain:
                return run, plain.index(old)
        raise AssertionError(f"{old!r} isn't in the document")

    def type(self, old: str, new: str) -> None:
        state = self.doc.get_state()
        run, start = self._run_with(old)
        del run[start:start + len(old)]
        run.insert(start, new)
        self.ws.send_bytes(create_update_message(self.doc.get_update(state)))

    def colour(self, words: str, color: str) -> None:
        """Restyles some words (the text stays the same): what the colour button does."""
        state = self.doc.get_state()
        run, start = self._run_with(words)
        run.format(start, start + len(words), {"textStyle": {"color": color}})
        self.ws.send_bytes(create_update_message(self.doc.get_update(state)))

    def receive(self) -> None:
        self.handle(self.ws.receive_bytes())


def login_as(client, email: str) -> str:
    """Signs `email` in (registering it into the owner's org first if needed) and returns its session cookie."""
    client.cookies.clear()
    res = client.post("/auth/login", json={"email": email, "password": "password123"})
    if res.status_code != 200:
        client.post("/auth/register", json={"email": email, "password": "password123", "full_name": email.split("@")[0]})
    return client.cookies["derham_session"]


@pytest.fixture
def team(client, monkeypatch):
    """Amina (owner) and Karim (member) of Acme, a contract, and analysis runs recorded instead of run."""
    started: list[str] = []

    async def fake_start(self, user, contract_id):
        started.append(user.email)
        return True

    monkeypatch.setattr(ContractService, "start_analysis", fake_start)
    signup(client, "amina@acme.dz")
    client.post("/organizations/invites", json={"emails": ["karim@acme.dz"]})
    contract = create_contract(client, content=CONTRACT)
    amina = client.cookies["derham_session"]
    karim = login_as(client, "karim@acme.dz")
    # Members open only what they're assigned (FR-ACC-01): Amina gives Karim the contract.
    login_as(client, "amina@acme.dz")
    karim_id = next(m["user_id"] for m in client.get("/organizations/members").json() if m["email"] == "karim@acme.dz")
    assert client.put(f"/contract/{contract['_id']}/assignees", json={"user_ids": [karim_id]}).status_code == 200
    client.cookies.clear()  # each socket carries its own cookie
    yield {"client": client, "id": contract["_id"], "amina": amina, "karim": karim, "started": started}
    rooms_module.rooms._rooms.clear()


def connect(team, who: str):
    return team["client"].websocket_connect(
        f"/contracts/{team['id']}/collab", headers={"cookie": f"derham_session={team[who]}"})


def versions(team, count: int, timeout: float = 5.0) -> list[dict]:
    """The contract's versions, newest first, once there are `count` (saving happens after the sockets close)."""
    client = team["client"]
    client.cookies.set("derham_session", team["amina"])
    deadline = time.monotonic() + timeout
    while True:
        found = client.get(f"/contract/{team['id']}/versions").json()
        if len(found) >= count or time.monotonic() > deadline:
            return found
        time.sleep(0.05)


def test_edits_reach_the_others_and_save_as_one_change_not_per_keystroke(team):
    with connect(team, "amina") as ws_a, connect(team, "karim") as ws_k:
        amina, karim = Editor(ws_a), Editor(ws_k)
        assert amina.text == richdoc.to_text(richdoc.from_markdown(CONTRACT))
        for old, new in [("60 days", "3 days"), ("3 days", "30 days"), ("30 days", "31 days")]:  # keystrokes
            amina.type(old, new)
            karim.receive()
        assert karim.text == amina.text

    found = versions(team, 2)
    assert len(found) == 2  # version 1 (created) and one change for all the keystrokes
    assert found[0]["version"] == 2 and found[0]["co_author_ids"] == []
    contract = team["client"].get(f"/contract/{team['id']}").json()
    assert contract["content"] == amina.text
    assert team["started"] == ["amina@acme.dz"]  # the change re-runs the analysis


def test_two_people_in_different_sections_get_their_own_changes(team):
    with connect(team, "amina") as ws_a, connect(team, "karim") as ws_k:
        amina, karim = Editor(ws_a), Editor(ws_k)
        amina.type("60 days", "30 days")
        karim.receive()
        karim.type("10 days", "5 days")
        amina.receive()

    found = versions(team, 3)
    feed = team["client"].get("/activity/changes").json()["items"]
    edited = [i for i in feed if i["kind"] == "edited"]
    assert [(i["author"]["email"], i["sections"], i["co_authors"]) for i in edited] == [
        ("karim@acme.dz", ["Delivery"], []), ("amina@acme.dz", ["Payment"], [])]
    assert (edited[0]["lines_added"], edited[0]["lines_removed"]) == (1, 1)
    assert edited[0]["contract_name"] == "Supply agreement" and found[0]["version"] == 3
    assert [v["sections"] for v in found[:2]] == [["Delivery"], ["Payment"]]  # each version says where it changed


def test_two_people_in_the_same_section_share_one_co_authored_change(team):
    with connect(team, "amina") as ws_a, connect(team, "karim") as ws_k:
        amina, karim = Editor(ws_a), Editor(ws_k)
        amina.type("60 days", "30 days")
        karim.receive()
        karim.type("The buyer", "The client")
        amina.receive()

    found = versions(team, 2)
    karim_id = team["client"].get("/organizations/members").json()
    karim_id = next(m["user_id"] for m in karim_id if m["email"] == "karim@acme.dz")
    assert len(found) == 2 and found[0]["co_author_ids"] == [karim_id]
    [change] = [i for i in team["client"].get("/activity/changes").json()["items"] if i["kind"] == "edited"]
    assert change["author"]["email"] == "amina@acme.dz"
    assert [p["email"] for p in change["co_authors"]] == ["karim@acme.dz"]


def test_a_pause_ends_a_change(team, monkeypatch):
    monkeypatch.setattr(rooms_module, "IDLE_SECONDS", 0.1)
    monkeypatch.setattr(rooms_module, "TICK_SECONDS", 0.05)
    with connect(team, "amina") as ws_a:
        amina = Editor(ws_a)
        amina.type("60 days", "30 days")
        assert len(versions(team, 2)) == 2  # saved while still connected, after the pause
        amina.type("30 days", "20 days")
    assert len(versions(team, 3)) == 3


def presence(client_id: int, clock: int, state: bytes) -> bytes:
    """An awareness update for one client: [count, id, clock, state as a string], each length a var uint < 128."""
    return create_awareness_message(bytes([1, client_id, clock, len(state)]) + state)


def test_presence_reaches_the_others_and_leaves_with_them(team):
    with connect(team, "amina") as ws_a:
        Editor(ws_a)
        ws_a.send_bytes(presence(42, 1, b'{"user":"Amina"}'))
        with connect(team, "karim") as ws_k:
            ws_k.send_bytes(create_sync_message(Doc()))
            seen = [ws_k.receive_bytes() for _ in range(3)]  # sync step 1, who is here, sync step 2
            assert any(m[0] == YMessageType.AWARENESS and b"Amina" in m for m in seen)
            ws_k.send_bytes(presence(43, 1, b'{"user":"Karim"}'))
            joined = ws_a.receive_bytes()
            assert joined[0] == YMessageType.AWARENESS and b"Karim" in joined
        left = ws_a.receive_bytes()  # Karim closed: his presence is removed from Amina's screen
        assert left[0] == YMessageType.AWARENESS and left.endswith(b"null")


def test_outsiders_are_refused(team):
    client = team["client"]
    with pytest.raises(WebSocketDisconnect) as signed_out:
        with client.websocket_connect(f"/contracts/{team['id']}/collab") as ws:
            ws.receive_bytes()
    assert signed_out.value.code == 4401

    other_org = login_as(client, "eve@other.dz")
    client.post("/organizations", json={"name": "Other"})
    client.cookies.clear()
    with pytest.raises(WebSocketDisconnect) as not_found:
        with client.websocket_connect(f"/contracts/{team['id']}/collab",
                                      headers={"cookie": f"derham_session={other_org}"}) as ws:
            ws.receive_bytes()
    assert not_found.value.code == 4404

    with pytest.raises(WebSocketDisconnect) as other_site:
        with client.websocket_connect(f"/contracts/{team['id']}/collab", headers={
                "cookie": f"derham_session={team['amina']}", "origin": "https://evil.example"}) as ws:
            ws.receive_bytes()
    assert other_site.value.code == 4403


def test_a_form_save_reaches_people_editing_live(team, monkeypatch):
    async def no_job(*args, **kwargs):
        return "job"

    monkeypatch.setattr(ContractService, "start_job", no_job)
    with connect(team, "karim") as ws_k:
        karim = Editor(ws_k)
        client = team["client"]
        client.cookies.set("derham_session", team["amina"])
        res = client.patch(f"/contract/{team['id']}", json={"content": CONTRACT.replace("60", "90"), "expected_version": 1})
        assert res.status_code == 200, res.text
        karim.receive()
        assert "90 days" in karim.text


def test_a_change_during_an_analysis_reruns_it_after(team, monkeypatch):
    monkeypatch.setattr(rooms_module, "TICK_SECONDS", 0.05)
    busy = [True, True]  # the analysis of an earlier text is still running for the first two tries

    async def start_when_free(self, user, contract_id):
        if busy:
            busy.pop()
            return False
        team["started"].append(user.email)
        return True

    monkeypatch.setattr(ContractService, "start_analysis", start_when_free)
    with connect(team, "amina") as ws_a:
        Editor(ws_a).type("60 days", "30 days")
    assert len(versions(team, 2)) == 2  # saved at once, not held back by the running analysis
    deadline = time.monotonic() + 5
    while not team["started"] and time.monotonic() < deadline:
        time.sleep(0.05)
    assert team["started"] == ["amina@acme.dz"] and not busy


def test_a_change_of_look_alone_is_saved_with_the_formatting(team):
    with connect(team, "amina") as ws_a, connect(team, "karim") as ws_k:
        amina, karim = Editor(ws_a), Editor(ws_k)
        amina.colour("60 days", "#c00000")  # the words stay the same: only their colour changes
        karim.receive()
        assert '"color": "#c00000"' in str(richdoc.normalize(ydoc.read(karim.fragment))).replace("'", '"')

    found = versions(team, 2)
    assert len(found) == 2  # a version even though no word changed
    doc = team["client"].get(f"/contract/{team['id']}").json()["content_doc"]
    runs = [n for block in doc["content"] for n in block.get("content", []) if n.get("type") == "text"]
    red = next(n for n in runs if "60 days" in n["text"])
    assert {"type": "textStyle", "attrs": {"color": "#c00000"}} in red["marks"]


def test_save_now_saves_live_edits_without_waiting(team, monkeypatch):
    monkeypatch.setattr(rooms_module, "IDLE_SECONDS", 3600)  # no pause would save it
    with connect(team, "karim") as ws_k:
        Editor(ws_k).type("60 days", "45 days")
        client = team["client"]
        client.cookies.set("derham_session", team["amina"])
        deadline = time.monotonic() + 3
        while "45 days" not in client.get(f"/contract/{team['id']}").json()["content"]:
            res = client.post(f"/contracts/{team['id']}/collab/save")  # the edit may still be on its way
            assert res.status_code == 200
            assert time.monotonic() < deadline, "the live edit was never saved"
            time.sleep(0.05)
        assert res.json()["version"] == 2
        [change] = [i for i in client.get("/activity/changes").json()["items"] if i["kind"] == "edited"]
        assert change["author"]["email"] == "karim@acme.dz"  # credited to who typed it, not who pressed Save
    assert client.post(f"/contracts/{'0' * 8}-0000-0000-0000-{'0' * 12}/collab/save").status_code == 404
