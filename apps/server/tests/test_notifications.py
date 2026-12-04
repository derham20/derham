import time

import pytest
from starlette.websockets import WebSocketDisconnect

from helpers import add_member, create_contract, signup
from test_pipeline import fake_llm, wait_for  # noqa: F401 — fake_llm is a fixture

LOGIN = {"password": "password123"}


def login(client, email):
    client.post("/auth/logout")
    assert client.post("/auth/login", json={"email": email, **LOGIN}).status_code == 200


def inbox(client):
    res = client.get("/notifications")
    assert res.status_code == 200, res.text
    return res.json()


def owner_and_member(client):
    """Acme with owner admin@acme.dz and member@acme.dz. Leaves the owner logged in; returns the member's id."""
    signup(client)
    add_member(client, "member@acme.dz", "member")
    login(client, "admin@acme.dz")
    return next(m["user_id"] for m in client.get("/organizations/members").json() if m["email"] == "member@acme.dz")


def test_inbox_needs_login_and_starts_empty(client):
    assert client.get("/notifications").status_code == 401
    signup(client)
    assert inbox(client) == {"notifications": [], "unread_count": 0}


def test_role_change_notifies_the_member_who_marks_it_read(client):
    member_id = owner_and_member(client)
    assert client.patch(f"/organizations/members/{member_id}", json={"role": "legal"}).status_code == 200
    # Nobody is told about their own action (the owner only has the "member joined" one).
    assert [n["type"] for n in inbox(client)["notifications"]] == ["member.joined"]

    login(client, "member@acme.dz")
    box = inbox(client)
    assert box["unread_count"] == 1
    note = box["notifications"][0]
    assert note["type"] == "member.role_changed" and "to Legal" in note["body"] and note["read"] is False
    read = client.post(f"/notifications/{note['id']}/read").json()
    assert read["read"] is True and inbox(client)["unread_count"] == 0
    # Someone else's notification can't be marked read.
    login(client, "admin@acme.dz")
    assert client.post(f"/notifications/{note['id']}/read").status_code == 404


def test_joining_through_an_invite_tells_the_owners(client):
    owner_and_member(client)
    box = inbox(client)
    assert [n["type"] for n in box["notifications"]] == ["member.joined"]
    assert "member@acme.dz" in box["notifications"][0]["body"]
    assert client.post("/notifications/read-all").json() == {"marked_read": 1}
    assert inbox(client)["unread_count"] == 0


def test_adding_an_existing_account_and_removing_it_tell_that_person(client):
    signup(client, "solo@other.dz", org=None)
    client.post("/auth/logout")
    signup(client)
    client.post("/organizations/invites", json={"emails": ["solo@other.dz"], "role": "legal"})
    solo = next(m for m in client.get("/organizations/members").json() if m["email"] == "solo@other.dz")
    client.delete(f"/organizations/members/{solo['user_id']}")
    login(client, "solo@other.dz")
    bodies = [n["body"] for n in inbox(client)["notifications"]]
    assert bodies == ["Test User removed you from Acme.", "Test User added you to Acme as Legal."]


def test_review_requests_go_to_owners_and_decisions_to_the_uploader(client):
    owner_and_member(client)
    login(client, "member@acme.dz")
    c = create_contract(client, name="Supply.pdf")
    client.patch(f"/contract/{c['_id']}/status", json={"status": "under_review"})
    assert inbox(client)["unread_count"] == 0

    login(client, "admin@acme.dz")
    request = inbox(client)["notifications"][0]
    assert request["type"] == "contract.review_requested" and request["link"] == f"/contracts/{c['_id']}"
    assert request["body"] == "Test User sent Supply.pdf for your review."
    client.patch(f"/contract/{c['_id']}/status", json={"status": "approved"})

    login(client, "member@acme.dz")
    assert inbox(client)["notifications"][0]["body"] == "Test User approved Supply.pdf."


def test_preferences_default_on_and_turned_off_they_hold_notifications_back(client):
    owner_and_member(client)
    login(client, "member@acme.dz")
    assert client.get("/notifications/preferences").json() == {
        "contract_updates": True, "policy_changes": True, "approval_requests": True}
    res = client.patch("/notifications/preferences", json={"policy_changes": False})
    assert res.json() == {"contract_updates": True, "policy_changes": False, "approval_requests": True}

    login(client, "admin@acme.dz")
    policy = {"name": "Payment terms", "country": "Algeria", "policy_type": "finance", "status": "active",
              "clauses": [{"title": "Pay within 60 days", "text": "Invoices are paid within 60 days."}]}
    assert client.post("/policies", json=policy).status_code == 201
    login(client, "member@acme.dz")
    assert inbox(client)["unread_count"] == 0  # turned off

    client.patch("/notifications/preferences", json={"policy_changes": True})
    login(client, "admin@acme.dz")
    client.post("/policies", json={**policy, "name": "Late fees"})
    login(client, "member@acme.dz")
    assert inbox(client)["notifications"][0]["body"] == "Test User published the policy Late fees."


def test_a_finished_analysis_tells_whoever_started_it(client, fake_llm):  # noqa: F811
    signup(client)
    c = create_contract(client, name="Lease.docx")
    job = client.post(f"/contract/{c['_id']}/extract-clauses").json()
    assert wait_for(client, job["job_id"])["status"] == "completed"
    deadline = time.time() + 5  # the notification is written right after the job turns completed
    while time.time() < deadline and not inbox(client)["notifications"]:
        time.sleep(0.05)
    note = inbox(client)["notifications"][0]
    assert note["type"] == "contract.extracted" and note["body"].startswith("Lease.docx is read:")
    assert note["link"] == f"/contracts/{c['_id']}"


def test_websocket_pushes_a_new_notification_live(client):
    member_id = owner_and_member(client)
    login(client, "member@acme.dz")
    member_cookie = f"derham_session={client.cookies.get('derham_session')}"
    client.post("/auth/login", json={"email": "admin@acme.dz", **LOGIN})  # the owner acts; the member's session stays

    with client.websocket_connect("/notifications/ws", headers={"cookie": member_cookie}) as ws:
        client.patch(f"/organizations/members/{member_id}", json={"role": "legal"})
        message = ws.receive_json()
    assert message["type"] == "notification"
    assert message["notification"]["type"] == "member.role_changed"
    assert "to Legal" in message["notification"]["body"]


def test_websocket_refuses_a_visitor_without_a_session(client):
    with pytest.raises(WebSocketDisconnect):
        with client.websocket_connect("/notifications/ws", headers={"cookie": "derham_session=nope"}) as ws:
            ws.receive_json()
