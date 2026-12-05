"""FR-AI-13: the assistant proposes edits in the chat; whoever can open the contract accepts, and the assistant types
the edit into the live document (everyone watching sees it appear), saved as a version by the person who accepted."""

import json
from datetime import datetime
from uuid import UUID

import pytest

from app.api.dependencies import OrgUser
from app.core.config import settings
from app.modules.chat import service as chat
from app.modules.collab import rooms as rooms_module
from app.modules.contracts.service import ContractService
from app.modules.copilot import service as copilot
from helpers import add_member, create_contract, login, signup

TEXT = "# 4. Termination\n\nEither party may terminate with fifteen (15) days' notice.\n\n# 5. Pay\n\nThe employer pays **all** dues."
OLD, NEW = "fifteen (15) days'", "one (1) month's"


@pytest.fixture(autouse=True)
def quiet(monkeypatch):
    monkeypatch.setattr(settings, "embed_api_key", "")  # full-text search only: no network

    async def no_analysis(self, user, contract_id):  # an accepted edit re-runs the analysis: not here
        return True

    monkeypatch.setattr(ContractService, "start_analysis", no_analysis)
    monkeypatch.setattr(rooms_module, "STEP_SECONDS", 0)  # type instantly in tests
    yield
    rooms_module.rooms._rooms.clear()


def owner(client) -> tuple[dict, OrgUser]:
    signup(client)
    contract = create_contract(client, name="Employment.docx", content=TEXT)
    me = client.get("/auth/me").json()
    return contract, OrgUser(id=UUID(me["id"]), email=me["email"], full_name="Test User", created_at=datetime.now(),
                             org_id=UUID(me["org_id"]), org_name="Acme", role="owner")


def propose(client, user, contract_id, **args):
    reply, proposal = client.portal.call(copilot.propose, user, args, UUID(contract_id), None)
    return reply, proposal


def content(client, contract_id) -> str:
    return client.get(f"/contract/{contract_id}").json()["content"]


def test_a_proposal_must_quote_the_contract_word_for_word(client):
    contract, me = owner(client)
    reply, proposal = propose(client, me, contract["_id"], kind="replace", target="thirty days", new_text="x")
    assert proposal is None and "word for word" in reply  # back to the model to fix, never shown
    reply, proposal = propose(client, me, contract["_id"], kind="replace",
                              target="fifteen  (15)\ndays'", new_text=NEW, rationale="Law 90-11 art. 73")
    assert proposal["target"] == OLD  # spacing differences resolved to the contract's own words
    assert proposal["status"] == "pending" and proposal["contract_name"] == "Employment.docx"


def test_accepting_saves_a_version_by_whoever_accepted(client):
    contract, me = owner(client)
    _, p = propose(client, me, contract["_id"], kind="replace", target=OLD, new_text=NEW)
    res = client.post(f"/contract/{contract['_id']}/proposals/{p['id']}/accept")
    assert res.status_code == 200, res.text
    assert res.json()["status"] == "accepted" and res.json()["applied_version"] == 2
    assert "one (1) month's notice" in content(client, contract["_id"])
    again = client.post(f"/contract/{contract['_id']}/proposals/{p['id']}/accept")
    assert again.status_code == 409  # a second click can't apply it twice


def test_the_user_can_reword_a_proposal_before_accepting_it(client):
    contract, me = owner(client)
    _, p = propose(client, me, contract["_id"], kind="replace", target=OLD, new_text=NEW)
    res = client.post(f"/contract/{contract['_id']}/proposals/{p['id']}/accept", json={"text": "thirty (30) days'"})
    assert res.json()["applied_text"] == "thirty (30) days'"
    assert "thirty (30) days' notice" in content(client, contract["_id"])


def test_insert_and_delete(client):
    contract, me = owner(client)
    _, ins = propose(client, me, contract["_id"], kind="insert", target="The employer pays all dues.",
                     new_text="Unpaid dues bear interest at the legal rate.")
    _, rem = propose(client, me, contract["_id"], kind="delete",
                     target="Either party may terminate with fifteen (15) days' notice.")
    client.post(f"/contract/{contract['_id']}/proposals/{ins['id']}/accept")
    client.post(f"/contract/{contract['_id']}/proposals/{rem['id']}/accept")
    text = content(client, contract["_id"])
    assert text.endswith("The employer pays all dues.\n\nUnpaid dues bear interest at the legal rate.")
    assert "terminate" not in text and "\n\n\n" not in text


def test_a_proposal_goes_stale_when_its_words_changed_meanwhile(client):
    contract, me = owner(client)
    _, p = propose(client, me, contract["_id"], kind="replace", target=OLD, new_text=NEW)
    _, other = propose(client, me, contract["_id"], kind="replace", target=OLD, new_text="ten (10) days'")
    client.post(f"/contract/{contract['_id']}/proposals/{other['id']}/accept")
    res = client.post(f"/contract/{contract['_id']}/proposals/{p['id']}/accept")
    assert res.status_code == 409 and "changed since" in res.json()["error"]["message"]
    rejected = client.post(f"/contract/{contract['_id']}/proposals/{p['id']}/reject")
    assert rejected.status_code == 409  # it is stale now, not pending


def test_reject_and_undo(client):
    contract, me = owner(client)
    _, p = propose(client, me, contract["_id"], kind="replace", target=OLD, new_text=NEW)
    _, q = propose(client, me, contract["_id"], kind="replace", target="all dues", new_text="every amount owed")
    assert client.post(f"/contract/{contract['_id']}/proposals/{q['id']}/reject").json()["status"] == "rejected"
    client.post(f"/contract/{contract['_id']}/proposals/{p['id']}/accept")
    undone = client.post(f"/contract/{contract['_id']}/proposals/{p['id']}/undo")
    assert undone.status_code == 200 and undone.json()["status"] == "undone"
    assert "fifteen (15) days' notice" in content(client, contract["_id"])


def test_settled_contracts_and_people_without_access_cannot_edit(client):
    contract, me = owner(client)
    _, p = propose(client, me, contract["_id"], kind="replace", target=OLD, new_text=NEW)
    add_member(client, "member@acme.dz", "member")  # not assigned this contract
    assert client.post(f"/contract/{contract['_id']}/proposals/{p['id']}/accept").status_code == 404

    login(client, "admin@acme.dz")
    for status in ("under_review", "approved"):
        client.patch(f"/contract/{contract['_id']}/status", json={"status": status})
    res = client.post(f"/contract/{contract['_id']}/proposals/{p['id']}/accept")
    assert res.status_code == 409 and "approved" in res.json()["error"]["message"]
    reply, none = propose(client, me, contract["_id"], kind="replace", target=OLD, new_text=NEW)
    assert none is None and "can't change" in reply


def test_with_the_contract_open_live_the_edit_is_typed_in_steps(client):
    contract, me = owner(client)
    _, p = propose(client, me, contract["_id"], kind="replace", target=OLD, new_text=NEW)
    cookie = f"derham_session={client.cookies.get('derham_session')}"
    with client.websocket_connect(f"/contracts/{contract['_id']}/collab", headers={"cookie": cookie}) as ws:
        ws.receive_bytes()  # the room's sync message: it is open now
        res = client.post(f"/contract/{contract['_id']}/proposals/{p['id']}/accept")
        assert res.status_code == 200, res.text
        updates = 0
        while updates < 6:  # erased, then typed, a few pieces at a time: several updates, not one
            message = ws.receive_bytes()
            updates += message[0] == 0 and message[1] == 2  # sync / update
    assert updates >= 6
    assert "one (1) month's notice" in content(client, contract["_id"])
    assert res.json()["applied_version"] == 2


def test_the_assistant_proposes_through_the_chat_and_the_session_keeps_it(client, monkeypatch):
    contract, _ = owner(client)
    rounds: list[int] = []

    async def fake_stream(messages, tools=None, tool_choice="auto"):
        rounds.append(1)
        if len(rounds) == 1:
            yield {"type": "tool_calls", "calls": [{"id": "e1", "name": "propose_edit", "arguments": json.dumps(
                {"kind": "replace", "target": OLD, "new_text": NEW, "rationale": "Law 90-11 art. 73"})}]}
        else:
            yield {"type": "token", "text": "I proposed a one-month notice period."}

    monkeypatch.setattr(chat, "chat_stream", fake_stream)
    res = client.post("/chat/stream", json={"message": "Make the notice one month", "contract_id": contract["_id"]})
    events = [json.loads(line[5:]) for line in res.text.splitlines() if line.startswith("data:")]
    proposals = [e["proposal"] for e in events if e["type"] == "edit_proposal"]
    assert len(proposals) == 1 and proposals[0]["target"] == OLD and proposals[0]["new_text"] == NEW
    session_id = next(e["session_id"] for e in events if e["type"] == "session")
    detail = client.get(f"/chat/sessions/{session_id}").json()
    assert [p["id"] for p in detail["proposals"]] == [proposals[0]["id"]]


def test_an_edit_answered_in_prose_gets_one_reminder_to_propose(client, monkeypatch):
    contract, _ = owner(client)
    seen: list[list[dict]] = []

    async def fake_stream(messages, tools=None, tool_choice="auto"):
        seen.append(list(messages))
        if len(seen) == 1:  # writes the new wording instead of proposing it
            yield {"type": "token", "text": "Proposed wording: «one (1) month's notice»."}
        elif len(seen) == 2:
            yield {"type": "tool_calls", "calls": [{"id": "e1", "name": "propose_edit", "arguments": json.dumps(
                {"kind": "replace", "target": OLD, "new_text": NEW, "rationale": "Law 90-11 art. 73"})}]}
        else:
            yield {"type": "token", "text": "Done: one card to accept."}

    monkeypatch.setattr(chat, "chat_stream", fake_stream)
    res = client.post("/chat/stream", json={"message": "Rewrite the notice period to one month",
                                            "contract_id": contract["_id"]})
    events = [json.loads(line[5:]) for line in res.text.splitlines() if line.startswith("data:")]
    assert [e["type"] for e in events].count("edit_proposal") == 1
    assert "didn't call propose_edit" in seen[1][-1]["content"]  # the reminder, once
    assert len(seen) == 3


def test_a_plain_question_gets_no_reminder(client, monkeypatch):
    contract, _ = owner(client)
    seen: list[int] = []

    async def fake_stream(messages, tools=None, tool_choice="auto"):
        seen.append(1)
        yield {"type": "token", "text": "The notice period is fifteen days."}

    monkeypatch.setattr(chat, "chat_stream", fake_stream)
    client.post("/chat/stream", json={"message": "What is the notice period?", "contract_id": contract["_id"]})
    assert len(seen) == 1
