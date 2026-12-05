import json
import re

import pytest

from app.core.config import settings
from app.core.llm import LLMError
from app.modules.chat import service as chat
from app.modules.health import router as health
from helpers import add_member, create_contract, signup
from test_policies import add_article


@pytest.fixture(autouse=True)
def no_embeddings(monkeypatch):
    monkeypatch.setattr(settings, "embed_api_key", "")  # full-text search only: no network in tests


def events(client, body):
    res = client.post("/chat/stream", json=body)
    assert res.status_code == 200, res.text
    return [json.loads(line[5:]) for line in res.text.splitlines() if line.startswith("data:")]


@pytest.fixture
def fake_model(monkeypatch):
    """Round 1: opens art. 22 by citation. Round 2: answers citing art. 18 (from the first search) and art. 22, plus
    a list number and an article never shown, which must not become sources."""
    seen: list[list[dict]] = []

    async def fake_stream(messages, tools=None, tool_choice="auto"):
        seen.append(list(messages))  # the chat appends to the same list each round
        if len(seen) == 1:
            yield {"type": "tool_calls", "calls": [
                {"id": "c1", "name": "get_article", "arguments": json.dumps({"law": "Law 90-11", "article": "art. 22"})}]}
        else:
            for word in ["Probation ", "is limited [Labour Relations Law art. 18] ", "and the week is 40 hours ",
                         "[Law 90-11, art. 22]. ", "Not [9] [Civil Code art. 106]."]:
                yield {"type": "token", "text": word}

    monkeypatch.setattr(chat, "chat_stream", fake_stream)
    return seen



FENCE = re.compile(r"<<<(?:UNTRUSTED [^>\n]*|END [0-9a-f]+)>>>\n?")


def unfence(text: str) -> str:
    """A tool reply without its untrusted-data markers (app.core.untrusted.fence)."""
    return FENCE.sub("", text).strip()


def assert_contract_is_fenced_data(messages: list[dict], text: str) -> None:
    """The contract reaches the model as fenced data in a user turn, never with the system's authority."""
    assert not any(text in m["content"] for m in messages if m["role"] == "system")
    assert any(text in m["content"] and "<<<UNTRUSTED contract" in m["content"]
               for m in messages if m["role"] == "user")

def test_chat_answers_from_the_corpus_and_attaches_cited_sources(client, fake_model):
    signup(client)
    add_article("18", "Le travailleur nouvellement recruté peut être soumis à une période d'essai.")
    add_article("22", "La durée légale hebdomadaire du travail est fixée à quarante heures.")
    out = events(client, {"message": "période d'essai"})

    assert [e["type"] for e in out if e["type"] != "token"] == ["session", "tool_call", "tool_call", "done"]
    assert out[1]["name"] == "search_algerian_law" and out[2]["name"] == "get_article"
    first_prompt = fake_model[0][-1]["content"]
    assert "[Labour Relations Law art. 18] Labour Relations Law (Law 90-11) (fr)" in first_prompt
    tool_reply = fake_model[1][-1]
    assert tool_reply["role"] == "tool" and tool_reply["content"].startswith("[Labour Relations Law art. 22]")

    text = "".join(e.get("text", "") for e in out if e["type"] == "token")
    assert text.startswith("Probation is limited [Labour Relations Law art. 18]")
    block = json.loads(text.split("```derham\n")[1].split("\n```")[0])
    assert block["type"] == "search_results"
    assert [r["title"] for r in block["results"]] == ["Labour Relations Law (Law 90-11), art. 18",
                                                      "Labour Relations Law (Law 90-11), art. 22"]
    assert block["results"][0]["url"] == "https://droit.mjustice.gov.dz/90-11.pdf#page=4"


def test_chat_reads_the_contract_it_is_asked_about(client, fake_model):
    signup(client)
    c = create_contract(client, "Supply", "# Supply\n\nThe buyer pays in 120 days.")
    out = events(client, {"message": "Is the payment term legal?", "contract_id": c["_id"]})
    assert out[-1]["type"] == "done"
    assert_contract_is_fenced_data(fake_model[0], "The buyer pays in 120 days.")


def test_chat_errors_are_events(client, monkeypatch):
    signup(client)

    async def down(messages, tools=None, tool_choice="auto"):
        raise LLMError("The AI service is unreachable (ConnectError)")
        yield  # pragma: no cover

    monkeypatch.setattr(chat, "chat_stream", down)
    out = events(client, {"message": "hello"})
    assert out[-1] == {"type": "error", "message": "The AI service is unreachable (ConnectError)", "code": 502}
    missing = events(client, {"message": "hello", "contract_id": "00000000-0000-0000-0000-000000000000"})
    assert missing == [{"type": "error", "message": "Contract not found", "code": 404}]
    gone = events(client, {"message": "hello", "session_id": "00000000-0000-0000-0000-000000000000"})
    assert gone == [{"type": "error", "message": "Conversation not found", "code": 404}]

    # The failed turn is saved with its error, so reopening the conversation shows what happened
    [session] = client.get("/chat/sessions").json()
    question, reply = client.get(f"/chat/sessions/{session['id']}").json()["messages"]
    assert question["content"] == "hello" and reply["error"] == "The AI service is unreachable (ConnectError)"


def test_chat_saves_the_conversation_and_remembers_earlier_turns(client, fake_model):
    signup(client)
    add_article("18", "Le travailleur nouvellement recruté peut être soumis à une période d'essai.")
    add_article("22", "La durée légale hebdomadaire du travail est fixée à quarante heures.")
    first = events(client, {"message": "  Période\nd'essai ?  "})
    assert first[0]["type"] == "session" and first[0]["title"] == "Période d'essai ?"
    sid = first[0]["session_id"]

    [listed] = client.get("/chat/sessions").json()
    assert listed["id"] == sid and listed["contract_id"] is None and listed["title"] == "Période d'essai ?"
    question, reply = client.get(f"/chat/sessions/{sid}").json()["messages"]
    assert question["role"] == "user" and question["content"] == "  Période\nd'essai ?  "
    assert reply["role"] == "assistant" and reply["error"] is None
    assert reply["content"].startswith("Probation is limited") and "```derham" in reply["content"]
    assert [c["name"] for c in reply["tool_calls"]] == ["search_algerian_law", "get_article"]

    # The follow-up continues the conversation: the model sees the earlier turn, without its sources block
    fake_model.clear()
    second = events(client, {"message": "And the working week?", "session_id": sid})
    assert second[0] == {"type": "session", "session_id": sid, "title": "Période d'essai ?"}
    prompt = fake_model[0]
    assert [m["role"] for m in prompt] == ["system", "user", "assistant", "user"]
    assert prompt[1]["content"] == "Période\nd'essai ?"
    assert prompt[2]["content"].startswith("Probation is limited") and "```derham" not in prompt[2]["content"]
    assert len(client.get(f"/chat/sessions/{sid}").json()["messages"]) == 4

    # A conversation started about a contract stays about it
    c = create_contract(client, "Supply", "# Supply\n\nThe buyer pays in 120 days.")
    about = events(client, {"message": "Payment term?", "contract_id": c["_id"]})
    sessions = client.get("/chat/sessions").json()
    assert [s["title"] for s in sessions] == ["Payment term?", "Période d'essai ?"]
    assert sessions[0]["contract_id"] == c["_id"] and sessions[0]["contract_name"] == "Supply"
    fake_model.clear()
    events(client, {"message": "And the penalty?", "session_id": about[0]["session_id"]})
    assert_contract_is_fenced_data(fake_model[0], "The buyer pays in 120 days.")

    # Renaming keeps its place in the history
    renamed = client.patch(f"/chat/sessions/{sid}", json={"title": "  Probation\n rules "})
    assert renamed.status_code == 200 and renamed.json()["title"] == "Probation rules"
    assert [s["title"] for s in client.get("/chat/sessions").json()] == ["Payment term?", "Probation rules"]
    assert client.patch(f"/chat/sessions/{sid}", json={"title": "   "}).status_code == 422
    assert client.patch(f"/chat/sessions/{sid}", json={"title": ""}).status_code == 422

    # Private to its author, and deletable
    add_member(client, "member@acme.dz", "member")
    assert client.get("/chat/sessions").json() == []
    assert client.get(f"/chat/sessions/{sid}").status_code == 404
    assert client.patch(f"/chat/sessions/{sid}", json={"title": "Mine"}).status_code == 404
    assert client.delete(f"/chat/sessions/{sid}").status_code == 404
    client.post("/auth/logout")
    client.post("/auth/login", json={"email": "admin@acme.dz", "password": "password123"})
    assert client.delete(f"/chat/sessions/{sid}").json() == {"detail": "deleted"}
    assert client.get(f"/chat/sessions/{sid}").status_code == 404
    assert [s["title"] for s in client.get("/chat/sessions").json()] == ["Payment term?"]


def test_chat_needs_a_login(client):
    assert client.post("/chat/stream", json={"message": "hi"}).status_code == 401


def test_llm_health(client, monkeypatch):
    async def models(base_url, api_key):
        return [settings.llm_model], None

    monkeypatch.setattr(health, "_models", models)
    monkeypatch.setattr(settings, "llm_base_url", "https://ap-southeast-1.maas.qwencloudapi.com/compatible-mode/v1")
    monkeypatch.setattr(settings, "llm_api_key", "k")
    monkeypatch.setattr(settings, "llm_model", "qwen4-max")
    health.reset_cache()
    out = client.get("/health/llm").json()
    assert out["provider"] == "qwen" and out["llm"]["reachable"] and out["hermes"]["reachable"]
    assert out["qdrant"] == {"reachable": False, "error": "The Algerian law corpus isn't loaded (make seed-law)"}
    health.reset_cache()


def test_chat_reads_the_orgs_contracts_and_policy_library(client, monkeypatch):
    from test_policies import add_seed_policy, new_policy

    signup(client)
    create_contract(client, "Supply agreement", "# Supply\n\nThe buyer pays in 120 days.")
    new_policy(client, name="Payment terms", clauses=[{"title": "Payment delay", "text": "Pay within 60 days.",
                                                       "numeric_limits": {"max_days": 60}, "mandatory": True}])
    add_seed_policy()
    seen: list[list[dict]] = []

    async def fake_stream(messages, tools=None, tool_choice="auto"):
        seen.append(list(messages))
        if len(seen) == 1:
            yield {"type": "tool_calls", "calls": [
                {"id": "a", "name": "list_my_contracts", "arguments": json.dumps({"status": "draft"})},
                {"id": "b", "name": "search_policies", "arguments": json.dumps({"query": "payment delay"})},
                {"id": "c", "name": "get_contract", "arguments": json.dumps({"contract": "supply"})},
                {"id": "d", "name": "get_contract", "arguments": json.dumps({"contract": "lease"})},
                {"id": "e", "name": "search_clauses", "arguments": json.dumps({"query": "pays days"})}]}
        else:
            yield {"type": "token", "text": "Supply agreement is still a draft."}

    monkeypatch.setattr(chat, "chat_stream", fake_stream)
    out = events(client, {"message": "Which contracts still need review?"})
    assert [e["name"] for e in out if e["type"] == "tool_call"] == [
        "search_algerian_law", "list_my_contracts", "search_policies", "get_contract", "get_contract",
        "search_clauses"]
    assert out[-1] == {"type": "done"}
    replies = {m["tool_call_id"]: m["content"] for m in seen[1] if m["role"] == "tool"}
    assert unfence(replies["a"]).startswith("1 contract(s):\n- Supply agreement (supply): draft")
    assert unfence(replies["b"]).startswith('- Policy "Payment terms" (your library, draft), clause "Payment delay" (mandatory)')
    assert 'Limits: {"max_days": 60}' in replies["b"]
    assert "The buyer pays in 120 days." in replies["c"]
    assert unfence(replies["d"]) == "No contract matching 'lease'. The contracts are: Supply agreement"
    assert unfence(replies["e"]) == '- Supply agreement, clause "Supply": The buyer pays in 120 days.'


def test_chat_caps_tool_calls_and_makes_the_last_round_answer(client, monkeypatch):
    signup(client)
    add_article("18", "Le travailleur nouvellement recruté peut être soumis à une période d'essai.")
    rounds: list[tuple[str, list[dict]]] = []

    async def greedy(messages, tools=None, tool_choice="auto"):
        rounds.append((tool_choice, list(messages)))
        if tool_choice == "none":
            yield {"type": "token", "text": "Probation [Labour Relations Law art. 18]."}
            return
        if len(rounds) == 1:
            yield {"type": "token", "text": "Let me check. "}
        yield {"type": "tool_calls", "calls": [
            {"id": f"r{len(rounds)}c{i}", "name": "search_algerian_law", "arguments": json.dumps({"query": f"q{i}"})}
            for i in range(8)]}

    monkeypatch.setattr(chat, "chat_stream", greedy)
    out = events(client, {"message": "période d'essai"})
    assert [r[0] for r in rounds] == ["auto"] * chat.MAX_TOOL_ROUNDS + ["none"]
    # 1 first search + 6 run per round; the 2 extra calls of each round are answered, not run
    assert sum(e["type"] == "tool_call" for e in out) == 1 + chat.MAX_TOOL_ROUNDS * chat.MAX_CALLS_PER_ROUND
    skipped = [m for m in rounds[1][1] if m["role"] == "tool" and m["content"].startswith("Not run")]
    assert [m["tool_call_id"] for m in skipped] == ["r1c6", "r1c7"]
    assert rounds[-1][1][-1] == {"role": "user", "content": chat.LAST_ROUND}
    text = "".join(e.get("text", "") for e in out if e["type"] == "token")
    assert text.startswith("Let me check. \n\nProbation [Labour Relations Law art. 18].") and "```derham" in text
    assert out[-1] == {"type": "done"}


def test_plain_text_filter_drops_markdown_split_across_chunks():
    plain = chat.PlainText()
    chunks = ["## Contracts", " to review\n**Sales", "** manager: *", "*draft*", "*\n#", "## Next\n- item C#", " is ok"]
    out = "".join(plain.feed(c) for c in chunks) + plain.flush()
    assert out == "Contracts to review\nSales manager: draft\nNext\n- item C# is ok"
