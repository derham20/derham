"""FR-ACC-01: owners see every contract and choose who else works on each; anyone else sees what they uploaded and
what they were assigned. Out of reach looks like missing (404), everywhere a contract can be reached."""

from datetime import datetime
from uuid import UUID

import pytest
from starlette.websockets import WebSocketDisconnect

from app.api.dependencies import OrgUser
from app.modules.chat.service import get_contract, list_my_contracts
from helpers import add_member, create_contract, login, share_with, signup

OWNER, MEMBER = "admin@acme.dz", "member@acme.dz"


def acme(client):
    """The owner with two contracts, and a member who has none of them. Leaves the owner logged in."""
    signup(client)
    shared = create_contract(client, name="Shared lease")
    private = create_contract(client, name="Board minutes")
    add_member(client, MEMBER, "member")
    login(client, OWNER)
    member_id = next(m["user_id"] for m in client.get("/organizations/members").json() if m["email"] == MEMBER)
    return shared["_id"], private["_id"], member_id


def names(client):
    return sorted(c["file_name"] for c in client.get("/contracts").json())


def test_owners_see_everything_members_only_what_they_were_given(client):
    shared, private, member_id = acme(client)
    assert names(client) == ["Board minutes", "Shared lease"]
    res = client.put(f"/contract/{shared}/assignees", json={"user_ids": [member_id]})
    assert res.status_code == 200 and [a["email"] for a in res.json()] == [MEMBER]

    login(client, MEMBER)
    assert names(client) == ["Shared lease"]
    assert client.get("/contracts/stats").json()["totalContracts"] == 1
    assert client.get(f"/contract/{shared}").json()["assignees"][0]["email"] == MEMBER
    for path in (f"/contract/{private}", f"/contract/{private}/versions", f"/contract/{private}/assignees"):
        assert client.get(path).status_code == 404, path  # same answer as a contract that doesn't exist
    assert client.patch(f"/contract/{private}/status", json={"status": "under_review"}).status_code == 404


def test_what_a_member_uploads_stays_theirs(client):
    acme(client)
    login(client, MEMBER)
    mine = create_contract(client, name="My NDA")
    assert names(client) == ["My NDA"]
    assert client.get(f"/contract/{mine['_id']}").status_code == 200
    login(client, OWNER)
    assert "My NDA" in names(client)  # and owners see it too


def test_only_owners_assign_and_only_to_their_own_members(client):
    shared, _, member_id = acme(client)
    stranger = "00000000-0000-0000-0000-000000000001"
    res = client.put(f"/contract/{shared}/assignees", json={"user_ids": [stranger]})
    assert res.status_code == 422 and "Not a member" in res.json()["error"]["message"]

    share_with(client, shared, MEMBER)
    res = client.put(f"/contract/{shared}/assignees", json={"user_ids": [member_id]})
    assert res.status_code == 403  # a member can't hand contracts out, even one they have


def test_assigning_tells_the_person_and_taking_it_back_removes_access(client):
    shared, _, member_id = acme(client)
    client.put(f"/contract/{shared}/assignees", json={"user_ids": [member_id]})
    client.put(f"/contract/{shared}/assignees", json={"user_ids": [member_id]})  # same list again: no second notice

    login(client, MEMBER)
    notes = [n for n in client.get("/notifications").json()["notifications"] if n["type"] == "contract.assigned"]
    assert [n["body"] for n in notes] == ["Test User gave you access to Shared lease."]
    assert notes[0]["link"] == f"/contracts/{shared}"

    login(client, OWNER)
    assert client.put(f"/contract/{shared}/assignees", json={"user_ids": []}).json() == []
    login(client, MEMBER)
    assert names(client) == [] and client.get(f"/contract/{shared}").status_code == 404


def test_an_assignee_works_on_a_contract_but_cannot_delete_it(client):
    shared, _, _ = acme(client)
    share_with(client, shared, MEMBER)
    assert client.patch(f"/contract/{shared}/status", json={"status": "under_review"}).status_code == 200
    res = client.delete(f"/contract/{shared}")
    assert res.status_code == 403 and "Only an owner" in res.json()["error"]["message"]
    mine = create_contract(client, name="Scratch")
    assert client.delete(f"/contract/{mine['_id']}").status_code == 200  # their own upload, they can


def test_the_home_feed_shows_only_changes_to_contracts_you_can_open(client):
    shared, private, member_id = acme(client)
    for cid in (shared, private):
        res = client.patch(f"/contract/{cid}", json={"name": f"Renamed {cid[:4]}", "expected_version": 1})
        assert res.status_code == 200, res.text
    assert len(client.get("/activity/changes").json()["items"]) == 2
    client.put(f"/contract/{shared}/assignees", json={"user_ids": [member_id]})
    login(client, MEMBER)
    assert [i["contract_id"] for i in client.get("/activity/changes").json()["items"]] == [shared]


def test_the_assistant_only_sees_the_contracts_you_can_open(client):
    shared, private, member_id = acme(client)
    client.put(f"/contract/{shared}/assignees", json={"user_ids": [member_id]})
    org_id = UUID(client.get("/organizations/me").json()["id"])
    member = OrgUser(id=UUID(member_id), email=MEMBER, full_name="Test User", created_at=datetime.now(),
                     org_id=org_id, org_name="Acme", role="member")
    listed = client.portal.call(list_my_contracts, member, None)
    assert "Shared lease" in listed and "Board minutes" not in listed
    assert "No contract matching" in client.portal.call(get_contract, member, "Board minutes")


def test_live_editing_refuses_someone_without_the_contract(client):
    _, private, _ = acme(client)
    login(client, MEMBER)
    cookie = f"derham_session={client.cookies.get('derham_session')}"
    with pytest.raises(WebSocketDisconnect) as refused:
        with client.websocket_connect(f"/contracts/{private}/collab", headers={"cookie": cookie}) as ws:
            ws.receive_bytes()
    assert refused.value.code == 4404
    assert client.post(f"/contracts/{private}/collab/save").status_code == 404


def test_leaving_the_organisation_drops_the_assignments(client):
    shared, _, member_id = acme(client)
    client.put(f"/contract/{shared}/assignees", json={"user_ids": [member_id]})
    client.delete(f"/organizations/members/{member_id}")
    client.post("/organizations/invites", json={"emails": [MEMBER]})  # back in, as an existing account
    login(client, MEMBER)
    assert names(client) == []
