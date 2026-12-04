import asyncio
import json
import uuid

import asyncpg
import pytest

from app.core.config import settings
from app.modules.policies import discovery
from conftest import ADMIN_DSN, TEST_DB
from helpers import add_member, signup
from test_pipeline import wait_for

SEED_ID = str(uuid.uuid4())
SEED_CLAUSES = [{
    "clause_id": "civil.consent", "title": "Free consent", "text": "Consent must be free.", "mandatory": True,
    "rule": {"severity": "blocking", "basis": [{"text_key": "ordonnance:75-58", "article": "86",
                                                 "source_url": "https://droit.mjustice.gov.dz/civil.pdf"}]},
}]


async def _sql(query: str, *args):
    conn = await asyncpg.connect(ADMIN_DSN.rsplit("/", 1)[0] + f"/{TEST_DB}")
    try:
        await conn.execute(query, *args)
    finally:
        await conn.close()


def add_seed_policy():
    asyncio.run(_sql(
        "INSERT INTO policies (id, org_id, created_by, name, country, policy_type, status, clauses) "
        "VALUES ($1, NULL, 'Derham legal library', 'Algerian Civil Code', 'Algeria', 'Civil law', 'active', $2::jsonb)",
        uuid.UUID(SEED_ID), json.dumps(SEED_CLAUSES)))


def add_article(num: str, body: str, ref: str | None = None):
    asyncio.run(_sql(
        "INSERT INTO legal_articles (ref, text_key, law_name, law_title, lang, doc_role, article_num, status, body, "
        "source_url, page, priority, content_hash) VALUES ($1, 'loi:90-11', 'Labour Relations Law (Law 90-11)', "
        "'Loi n° 90-11 relative aux relations de travail', 'fr', 'base', $2, 'original', $3, "
        "'https://droit.mjustice.gov.dz/90-11.pdf', 4, 0, 'h')",
        ref or f"x:{num}", num, body))


def new_policy(client, **fields):
    body = {"name": "Payment terms", "policy_type": "Finance",
            "clauses": [{"title": "Payment delay", "text": "Pay within 60 days", "numeric_limits": {"max_days": 60},
                         "mandatory": True}]} | fields
    res = client.post("/policies", json=body)
    assert res.status_code == 201, res.text
    return res.json()


def test_policy_crud(client):
    signup(client)
    p = new_policy(client)
    assert p["country"] == "Algeria" and p["status"] == "draft" and p["version"] == 1
    assert p["created_by"] == "admin@acme.dz" and not p["shared"]
    assert p["clauses"][0]["clause_id"] and p["clauses"][0]["numeric_limits"] == {"max_days": 60}

    assert client.get(f"/policies/{p['id']}").json()["name"] == "Payment terms"
    res = client.patch(f"/policies/{p['id']}", json={"status": "active", "name": "Payment terms v2"})
    assert res.status_code == 200 and res.json()["version"] == 2 and res.json()["status"] == "active"

    assert client.delete(f"/policies/{p['id']}").json() == {"detail": "deleted"}
    assert client.get(f"/policies/{p['id']}").status_code == 404
    assert client.get("/policies").json() == []
    assert client.delete(f"/policies/{p['id']}").status_code == 404
    assert client.patch(f"/policies/{p['id']}", json={"status": "deleted"}).status_code == 404

    # The status dialog deletes by setting the status
    q = new_policy(client, name="Short-lived")
    assert client.patch(f"/policies/{q['id']}", json={"status": "deleted"}).json()["status"] == "deleted"
    assert client.get("/policies").json() == []
    assert client.post("/policies", json={"name": "", "policy_type": "x"}).status_code == 422


def test_filters_my_library_and_facets(client):
    signup(client)
    add_seed_policy()
    new_policy(client, name="Data retention", policy_type="Data protection", status="active")
    new_policy(client, name="Late payment", country="Tunisia")

    everything = client.get("/policies").json()
    assert [p["name"] for p in everything] == ["Data retention", "Late payment", "Algerian Civil Code"]
    mine = client.get("/policies", params={"created_by": "admin@acme.dz"}).json()
    assert {p["name"] for p in mine} == {"Data retention", "Late payment"}
    assert [p["name"] for p in client.get("/policies", params={"status": "active", "created_by": "admin@acme.dz"}).json()] == ["Data retention"]
    assert [p["name"] for p in client.get("/policies", params={"country": "Tunisia"}).json()] == ["Late payment"]
    assert [p["name"] for p in client.get("/policies", params={"q": "civil"}).json()] == ["Algerian Civil Code"]
    assert client.get("/policies/facets").json() == {
        "countries": ["Algeria", "Tunisia"], "policy_types": ["Civil law", "Data protection", "Finance"]}


def test_shared_pool_is_read_only_and_imports_as_a_draft_copy(client):
    signup(client)
    add_seed_policy()
    seed = client.get(f"/policies/{SEED_ID}").json()
    assert seed["shared"] and seed["clauses"][0]["rule"]["severity"] == "blocking"
    assert client.patch(f"/policies/{SEED_ID}", json={"name": "Mine"}).status_code == 403
    assert client.delete(f"/policies/{SEED_ID}").status_code == 403

    res = client.post("/policies/import", json={"source_policy_id": SEED_ID, "custom_name": "Our civil rules"})
    assert res.status_code == 201, res.text
    copy = res.json()
    assert copy["status"] == "draft" and copy["source_policy_id"] == SEED_ID and not copy["shared"]
    assert copy["created_by"] == "admin@acme.dz" and copy["clauses"] == seed["clauses"]
    assert client.post("/policies/import", json={"source_policy_id": str(uuid.uuid4()),
                                                 "custom_name": "x"}).status_code == 404

    # The editor sends back only the fields it shows: the clause keeps its legal basis.
    edited = {k: v for k, v in copy["clauses"][0].items() if k != "rule"} | {"text": "Consent must be free and informed."}
    res = client.patch(f"/policies/{copy['id']}", json={"clauses": [edited]})
    assert res.json()["clauses"][0]["rule"] == SEED_CLAUSES[0]["rule"]
    assert res.json()["clauses"][0]["text"] == "Consent must be free and informed."


def test_bulk_create_skips_names_already_in_the_library(client):
    signup(client)
    new_policy(client, name="Probation")
    found = [{"name": n, "country": "Algeria", "policy_type": "Employment", "source_url": f"https://x/{i}",
              "source_title": "Loi 90-11", "clauses": [{"title": "Probation", "text": "At most 6 months."}]}
             for i, n in enumerate(["Probation", "Working time", "working time"])]
    res = client.post("/policies/bulk", json=found)
    assert res.status_code == 201, res.text
    out = res.json()
    assert [p["name"] for p in out["created"]] == ["Working time"] and out["skipped"] == ["Probation", "working time"]
    created = out["created"][0]
    assert created["status"] == "draft" and created["clauses"][0]["mandatory"] is False
    assert "Loi 90-11 (https://x/1)" in created["description"]


def test_policies_are_isolated_per_org_and_viewers_only_read(client):
    signup(client)
    p = new_policy(client)
    add_member(client, "viewer@acme.dz", "viewer")
    assert len(client.get("/policies").json()) == 1
    assert client.post("/policies", json={"name": "x", "policy_type": "y"}).status_code == 403
    assert client.patch(f"/policies/{p['id']}", json={"name": "x"}).status_code == 403
    assert client.delete(f"/policies/{p['id']}").status_code == 403
    client.post("/auth/logout")
    signup(client, "other@corp.dz", org="Corp")
    assert client.get("/policies").json() == []
    assert client.get(f"/policies/{p['id']}").status_code == 404


@pytest.fixture
def fake_discovery_llm(monkeypatch):
    monkeypatch.setattr(settings, "embed_api_key", "")  # full-text search only: no network in tests
    replies = {
        "_Queries": {"queries": ["période d'essai", "durée du travail"]},
        "_Drafts": {"policies": [
            {"name": "Probation and working time", "description": "From Law 90-11.",
             "clauses": [{"title": "Probation", "requirement": "Probation at most 6 months.", "articles": ["Labour Relations Law art. 18", "Law 90-11 art. 22"]},
                         {"title": "Invented", "requirement": "Something the law does not say.",
                          "articles": ["Civil Code art. 999", "[18]"]}]},
            {"name": "Unsupported", "clauses": [{"title": "x", "requirement": "y", "articles": []}]},
        ]},
    }

    async def fake_chat_json(messages, schema):
        return schema.model_validate(replies[schema.__name__])

    monkeypatch.setattr(discovery, "chat_json", fake_chat_json)


def test_discovery_grounds_every_clause_in_the_corpus(client, fake_discovery_llm):
    signup(client)
    add_article("18", "Le travailleur nouvellement recruté peut être soumis à une période d'essai de six mois.")
    add_article("22", "La durée légale hebdomadaire du travail est fixée à quarante heures.")
    res = client.post("/templates/discover", json={"country": "Algeria", "policy_type": "Employment"})
    assert res.status_code == 202, res.text
    job = wait_for(client, res.json()["job_id"])
    assert job["status"] == "completed", job
    [candidate] = job["result"]["candidates"]  # the policy with no supported clause is dropped
    assert candidate["source_title"] == "Loi n° 90-11 relative aux relations de travail"
    assert candidate["source_url"].startswith("https://droit.mjustice.gov.dz/90-11.pdf#page=4")
    [clause] = candidate["clauses"]  # the clause citing a non-existent article is dropped
    assert clause["title"] == "Probation"
    assert clause["text"].endswith("Legal basis: Labour Relations Law (Law 90-11), arts. 18, 22.") or \
        clause["text"].endswith("Legal basis: Labour Relations Law (Law 90-11), arts. 22, 18.")
    assert job["result"]["sources"][0]["title"] == "Loi n° 90-11 relative aux relations de travail"


def test_discovery_covers_algeria_only(client):
    signup(client)
    res = client.post("/templates/discover", json={"country": "France", "policy_type": "Employment"})
    assert res.status_code == 422 and "Algerian law" in res.json()["error"]["message"]
