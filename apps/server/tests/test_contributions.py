"""The home page's activity grid: owners see everything everyone in their organisation did, members their own."""

from datetime import datetime
from zoneinfo import ZoneInfo

from helpers import add_member, create_contract, signup


def counts(client, scope="mine"):
    res = client.get(f"/activity/contributions?scope={scope}&tz=Africa/Algiers")
    assert res.status_code == 200, res.text
    return res.json()


def test_owners_see_the_team_and_members_only_themselves(client):
    signup(client, "owner@acme.dz")
    create_contract(client, name="Owner's contract")  # org created + contract written: 2 actions
    add_member(client, "member@acme.dz", "member")  # now signed in as the member
    c = create_contract(client, name="Member's contract")
    client.patch(f"/contract/{c['_id']}/status", json={"status": "under_review", "expected_version": 1})

    mine = counts(client)
    assert mine["scope"] == "mine" and mine["total"] == 3  # joined, wrote a contract, submitted it for review
    assert client.get("/activity/contributions?scope=team").status_code == 403  # members: their own only
    today = datetime.now(ZoneInfo("Africa/Algiers")).date().isoformat()  # the day asked for is an Algiers day
    member_day = client.get(f"/activity/day?date={today}&tz=Africa/Algiers").json()
    assert {e["actor"]["email"] for e in member_day} == {"member@acme.dz"}
    assert [e["action_type"] for e in member_day] == ["contract.under_review", "contract.written", "member.joined"]
    assert member_day[0]["contract_name"] == "Member's contract"

    client.post("/auth/logout")
    client.post("/auth/login", json={"email": "owner@acme.dz", "password": "password123"})
    team = counts(client, "team")
    assert team["total"] > counts(client)["total"]  # everyone's, not just the owner's
    team_day = client.get(f"/activity/day?date={today}&scope=team&tz=Africa/Algiers").json()
    assert {e["actor"]["email"] for e in team_day} == {"owner@acme.dz", "member@acme.dz"}
    assert any(e["action_type"] == "contract.under_review" for e in team_day)  # the member's review submission
    assert client.get("/activity/contributions?scope=team&tz=Mars/Olympus").status_code == 422
