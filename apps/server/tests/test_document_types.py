"""The analysis reads what kind of document a contract is, names its category, and checks it only against the
policies that concern that kind; and every version is kept with its author, to be read again."""

import json

import pytest

from app.modules.contracts import compliance, key_facts, pipeline
from app.modules.contracts.doctypes import applies
from helpers import create_contract, signup
from test_pipeline import CLAUSES, fake_answer, wait_for


@pytest.fixture
def llm(monkeypatch):
    """The AI, faked: reads the contract as an employment contract with its key facts, and records the rules the
    compliance check was given."""
    sent: list[dict] = []

    async def fake_chat_json(messages, schema, **kwargs):
        if schema is pipeline.ExtractionResult:
            return schema.model_validate({**CLAUSES, "document_type": "employment_contract", "profile": {
                "parties": [{"name": "Acme", "role": "employer", "kinds": ["employeur"], "country": "Algeria"},
                            {"name": "Karim", "role": "employee", "kinds": ["salarie"], "country": "Algeria"}],
                "currencies": ["DZD"]}})
        if schema is key_facts.Facts:
            return schema.model_validate({"facts": [
                {"key": "duration", "value": "Open-ended", "excerpt": "durée  indéterminée", "line": 1},
                {"key": "remote_work", "label": "Remote work", "value": "No", "excerpt": "Droit algérien", "line": 3},
                {"key": "salary", "value": ""}]})
        if schema is compliance.Routing:
            sent.append(json.loads(messages[-1]["content"]))
        return schema.model_validate(fake_answer(messages, schema))

    monkeypatch.setattr(pipeline, "chat_json", fake_chat_json)
    monkeypatch.setattr(compliance, "chat_json", fake_chat_json)
    monkeypatch.setattr(key_facts, "chat_json", fake_chat_json)
    return sent


def policy(client, name, policy_type):
    res = client.post("/policies", json={"name": name, "policy_type": policy_type, "status": "active",
                                         "clauses": [{"title": f"Rule from {name}", "text": "A rule."}]})
    assert res.status_code in (200, 201), res.text


def test_the_document_type_names_the_category_and_picks_the_policies(client, llm):
    signup(client)
    policy(client, "Labour rules", "Employment")
    policy(client, "Insurance rules", "Insurance")
    policy(client, "House rules", "Our own checklist")  # an org's own kind: always applies
    c = create_contract(client, content="Le salarié est engagé pour une durée indéterminée.\n\nDroit algérien.")
    wait_for(client, client.post(f"/contract/{c['_id']}/extract-clauses").json()["job_id"])
    contract = client.get(f"/contract/{c['_id']}").json()
    assert contract["document_type"] == "employment_contract"
    assert contract["category"] == "supply"  # one was chosen: it stays

    wait_for(client, client.post(f"/contract/{c['_id']}/compliance-check").json()["job_id"])
    routed = next(p for p in llm if p["clauses"])  # the clauses' routing (another call routes the document's rules)
    assert routed["document_type"] == "Employment contract"
    rules = [r["title"] for r in routed["rules"]]
    assert "Rule from Labour rules" in rules and "Rule from House rules" in rules
    assert "Rule from Insurance rules" not in rules  # not insurance law

    contract = client.get(f"/contract/{c['_id']}").json()
    facts = contract["profile"]["key_fields"]
    assert [(f["key"], f["label"], f["clause_id"], f["found"]) for f in facts] == [
        ("duration", "Duration", "c1", False), ("remote_work", "Remote work", "c2", True)]  # an empty one is left out
    duration = facts[0]
    # Where it is, to highlight it in place: the document's own words (spaced as in the text, not as copied).
    assert contract["content"][duration["start"]:duration["end"]] == "durée indéterminée" == duration["excerpt"]


def test_an_uncategorised_contract_gets_its_category_from_the_analysis(client, llm):
    signup(client)
    res = client.post("/contract/content", json={"file_name": "Contrat", "content": "Le salarié est engagé.\n\nFin."})
    c = res.json()
    assert c["category"] is None
    wait_for(client, client.post(f"/contract/{c['_id']}/extract-clauses").json()["job_id"])
    assert client.get(f"/contract/{c['_id']}").json()["category"] == "Employment contract"


def test_which_policies_concern_which_documents():
    assert applies("Employment", "employment_contract") and not applies("Employment", "lease")
    assert applies("Civil law", "lease") and not applies("Civil law", "invoice")  # an invoice isn't a contract
    assert applies("Insurance", "other")  # unknown kind of document: nothing ruled out
    assert applies("Our own checklist", "lease")  # an organisation's own kind of policy


def test_every_version_is_kept_with_its_author_and_can_be_read_again(client, monkeypatch):
    from app.modules.contracts import service

    async def no_job(*args, **kwargs):
        return "job"

    monkeypatch.setattr(service.ContractService, "start_job", no_job)
    signup(client)
    c = create_contract(client, content="# Paiement\n\nLe client paie sous 60 jours.")
    client.patch(f"/contract/{c['_id']}", json={"content": "# Paiement\n\nLe client paie sous 30 jours.",
                                                "expected_version": 1})
    listed = client.get(f"/contract/{c['_id']}/versions").json()
    assert [(v["version"], v["kept"]) for v in listed] == [(2, True), (1, True)]

    first = client.get(f"/contract/{c['_id']}/versions/1").json()
    assert "60 jours" in first["content"] and first["content_doc"]["content"][0]["type"] == "heading"
    me = client.get("/auth/me").json()["id"]
    second = client.get(f"/contract/{c['_id']}/versions/2").json()
    assert "30 jours" in second["content"] and second["author_id"] == me
    assert second["diff_summary"] == {"lines_added": 1, "lines_removed": 1, "changed": True}
    assert client.get(f"/contract/{c['_id']}/versions/9").status_code == 404
