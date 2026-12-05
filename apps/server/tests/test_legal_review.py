"""FR-WF-02: legal reviewers. Everything a member can do, plus: open any contract sent for review in their
organisation, approve or reject it (a rejection says why), and keep the contracts they decided."""

from helpers import add_member, create_contract, login, signup

OWNER, LEGAL, MEMBER = "admin@acme.dz", "legal@acme.dz", "member@acme.dz"


def acme(client):
    """Acme with an owner, a legal reviewer and a member; the member has a draft and a contract under review.
    Leaves the legal reviewer logged in."""
    signup(client)
    add_member(client, LEGAL, "legal")
    login(client, OWNER)
    add_member(client, MEMBER, "member")
    draft = create_contract(client, name="Draft lease")
    sent = create_contract(client, name="Supply.pdf")
    assert client.patch(f"/contract/{sent['_id']}/status", json={"status": "under_review"}).status_code == 200
    login(client, LEGAL)
    return draft["_id"], sent["_id"]


def names(client):
    return sorted(c["file_name"] for c in client.get("/contracts").json())


def test_a_legal_reviewer_sees_what_is_under_review_but_not_drafts(client):
    draft, sent = acme(client)
    assert names(client) == ["Supply.pdf"]
    assert client.get("/contracts/stats").json()["totalContracts"] == 1
    assert client.get(f"/contract/{sent}").status_code == 200
    assert client.get(f"/contract/{draft}").status_code == 404  # someone else's draft: out of reach
    request = client.get("/notifications").json()["notifications"][0]
    assert request["type"] == "contract.review_requested" and request["link"] == f"/contracts/{sent}"

    login(client, OWNER)  # a plain member doesn't see others' contracts under review
    add_member(client, "other@acme.dz", "member")
    assert names(client) == []


def test_a_legal_reviewer_approves_and_keeps_the_contract(client):
    _, sent = acme(client)
    res = client.patch(f"/contract/{sent}/status", json={"status": "approved", "note": "Clean."})
    assert res.status_code == 200, res.text
    review = res.json()["review"]
    assert (review["decision"], review["reviewer_role"], review["note"]) == ("approved", "legal", "Clean.")
    assert names(client) == ["Supply.pdf"]  # no longer under review, still theirs to open

    login(client, MEMBER)
    assert client.get("/notifications").json()["notifications"][0]["body"] == 'Test User approved Supply.pdf. “Clean.”'


def test_a_rejection_says_why(client):
    _, sent = acme(client)
    res = client.patch(f"/contract/{sent}/status", json={"status": "rejected"})
    assert res.status_code == 422
    res = client.patch(f"/contract/{sent}/status", json={"status": "rejected", "note": "Pay in DZD, not EUR."})
    assert res.status_code == 200 and res.json()["review"]["note"] == "Pay in DZD, not EUR."

    login(client, MEMBER)  # the author fixes it and sends it back: the reviewer sees it again
    assert client.patch(f"/contract/{sent}/status", json={"status": "under_review"}).status_code == 200
    assert client.get(f"/contract/{sent}").json()["review"]["decision"] == "rejected"  # the last word stays visible


def test_members_still_cannot_decide(client):
    _, sent = acme(client)
    login(client, MEMBER)
    res = client.patch(f"/contract/{sent}/status", json={"status": "approved"})
    assert res.status_code == 403
    assert "Only an owner or a legal reviewer can approve, reject or request changes" in res.text


def test_owners_still_decide(client):
    _, sent = acme(client)
    login(client, OWNER)
    res = client.patch(f"/contract/{sent}/status", json={"status": "approved"})
    assert res.status_code == 200 and res.json()["review"]["reviewer_role"] == "owner"


def with_clauses(client, sent):
    """Gives the contract under review two clauses (as extraction would), as the legal reviewer."""
    from sqlalchemy import text

    from app.core.database import engine

    clauses = '[{"clause_id": "c1", "heading": "Paiement", "text": "Payable en EUR."},' \
              ' {"clause_id": "c2", "heading": "Durée", "text": "Un an."}]'

    async def write():
        async with engine.begin() as conn:
            await conn.execute(text("UPDATE contracts SET clauses = CAST(:c AS jsonb) WHERE id = :i"),
                               {"c": clauses, "i": sent})

    client.portal.call(write)


def test_a_legal_reviewer_requests_changes_in_chosen_clauses(client):
    _, sent = acme(client)
    with_clauses(client, sent)
    ask = {"status": "changes_requested", "note": "Two fixes before approval."}
    assert client.patch(f"/contract/{sent}/status", json=ask).status_code == 422  # no clause picked
    bad = {**ask, "clause_requests": [{"clause_id": "c9", "note": "?"}]}
    assert client.patch(f"/contract/{sent}/status", json=bad).status_code == 422  # not a clause of this contract
    ask["clause_requests"] = [{"clause_id": "c1", "note": "Pay in DZD (Law 23-09 art. 4)."},
                              {"clause_id": "c2", "note": "State the notice period."}]
    res = client.patch(f"/contract/{sent}/status", json=ask)
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["status"] == "changes_requested"
    assert [(r["clause_id"], r["heading"]) for r in body["review"]["clause_requests"]] == [("c1", "Paiement"),
                                                                                         ("c2", "Durée")]
    assert names(client) == ["Supply.pdf"]  # the reviewer keeps it while the author works on it

    login(client, MEMBER)
    note = client.get("/notifications").json()["notifications"][0]
    assert note["type"] == "contract.changes_requested"
    assert note["body"] == "Test User requested changes to Supply.pdf in 2 clauses. “Two fixes before approval.”"
    assert client.patch(f"/contract/{sent}/status", json={"status": "approved"}).status_code == 409  # not from here
    assert client.patch(f"/contract/{sent}/status", json={"status": "under_review"}).status_code == 200  # resubmit


def test_an_approved_contract_is_complete_and_its_text_is_settled(client):
    _, sent = acme(client)
    with_clauses(client, sent)
    approved = client.patch(f"/contract/{sent}/status", json={"status": "approved"}).json()
    login(client, MEMBER)
    res = client.patch(f"/contract/{sent}", json={"content": "# New text", "expected_version": approved["version"]})
    assert res.status_code == 409 and "complete" in res.text
    assert client.patch(f"/contract/{sent}/clauses/c1", json={"text": "Changed."}).status_code == 409
    assert client.post(f"/contract/{sent}/clauses/c1/regenerate").status_code == 409
    renamed = client.patch(f"/contract/{sent}", json={"name": "Supply (final).pdf", "expected_version": approved["version"]})
    assert renamed.status_code == 200, renamed.text  # its name can still change
    assert client.get("/contracts/stats").json()["completedContracts"] == 1
