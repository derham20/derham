import pytest


def register(client, email, name="User"):
    res = client.post("/auth/register", json={"email": email, "password": "password123", "full_name": name})
    assert res.status_code == 201, res.text
    return res.json()


def test_create_org_makes_creator_owner(client):
    register(client, "admin@acme.dz")
    assert client.get("/organizations/me").status_code == 404
    assert client.get("/auth/me").json()["org_id"] is None

    res = client.post("/organizations", json={"name": "  Acme  "})
    assert res.status_code == 201
    org = res.json()
    assert org["name"] == "Acme" and org["role"] == "owner"
    assert client.get("/organizations/me").json() == org
    assert client.get("/auth/me").json()["org_id"] == org["id"]
    assert client.post("/organizations", json={"name": "Second"}).status_code == 409


def test_invite_then_register_auto_joins(client):
    register(client, "admin@acme.dz")
    org = client.post("/organizations", json={"name": "Acme"}).json()

    res = client.post("/organizations/invites", json={"emails": ["New@Acme.dz", "new@acme.dz", "admin@acme.dz"]})
    assert res.status_code == 200
    assert res.json()["results"] == [
        {"email": "new@acme.dz", "status": "invited"},
        {"email": "admin@acme.dz", "status": "already_member"},
    ]
    again = client.post("/organizations/invites", json={"emails": ["new@acme.dz"]}).json()
    assert again["results"][0]["status"] == "already_invited"

    client.post("/auth/logout")
    user = register(client, "new@acme.dz")
    assert user["joined_org"] is True
    me_org = client.get("/organizations/me").json()
    assert me_org["id"] == org["id"] and me_org["role"] == "member"


def test_invite_existing_orgless_user_adds_them(client):
    register(client, "solo@acme.dz")
    client.post("/auth/logout")
    register(client, "admin@acme.dz")
    client.post("/organizations", json={"name": "Acme"})
    res = client.post("/organizations/invites", json={"emails": ["solo@acme.dz"], "role": "member"})
    assert res.json()["results"] == [{"email": "solo@acme.dz", "status": "added"}]


def test_only_owners_invite(client):
    register(client, "admin@acme.dz")
    client.post("/organizations", json={"name": "Acme"})
    client.post("/organizations/invites", json={"emails": ["member@acme.dz"], "role": "member"})
    client.post("/auth/logout")
    register(client, "member@acme.dz")
    res = client.post("/organizations/invites", json={"emails": ["x@acme.dz"]})
    assert res.status_code == 403


def test_orgless_user_cannot_invite(client):
    register(client, "solo@acme.dz")
    assert client.post("/organizations/invites", json={"emails": ["x@acme.dz"]}).status_code == 403


@pytest.fixture
def outbox(monkeypatch):
    from app.modules.organizations import emails

    sent: list[dict] = []

    async def fake_send(to, subject, text, html=None):
        sent.append({"to": to, "subject": subject, "text": text, "html": html})
        return True

    monkeypatch.setattr(emails, "send_mail", fake_send)
    return sent


def test_invites_email_the_people_invited_or_added(client, outbox, monkeypatch):
    from app.core.config import settings

    monkeypatch.setattr(settings, "app_url", "https://app.derham.dz/")
    register(client, "solo@acme.dz")
    client.post("/auth/logout")
    register(client, "admin@acme.dz", "Amina Bensalem")
    client.post("/organizations", json={"name": "Acme <SARL>"})
    client.post("/organizations/invites", json={"emails": ["old@acme.dz"]})
    outbox.clear()

    res = client.post("/organizations/invites", json={
        "emails": ["new@acme.dz", "solo@acme.dz", "old@acme.dz", "admin@acme.dz"], "role": "member"})
    assert [r["status"] for r in res.json()["results"]] == ["invited", "added", "already_invited", "already_member"]
    assert [m["to"] for m in outbox] == ["new@acme.dz", "solo@acme.dz"]  # nothing new for the other two

    invited, added = outbox
    assert invited["subject"] == "Amina Bensalem invited you to Acme <SARL> on Derham"
    assert "join Acme <SARL> on Derham as a member" in invited["text"]
    assert "Amina Bensalem (admin@acme.dz)" in invited["text"] and "(new@acme.dz)" in invited["text"] and "https://app.derham.dz/register" in invited["text"]
    assert "Acme &lt;SARL&gt;" in invited["html"] and "Acme <SARL>" not in invited["html"]
    assert added["subject"] == "Amina Bensalem added you to Acme <SARL> on Derham"
    assert "https://app.derham.dz/login" in added["text"]


def test_a_mail_failure_never_fails_the_invite(client, monkeypatch):
    from app.core.mail import MailError
    from app.modules.organizations import emails

    async def down(*args, **kwargs):
        raise MailError("Couldn't send the email (ConnectionRefusedError)")

    monkeypatch.setattr(emails, "send_mail", down)
    register(client, "admin@acme.dz")
    client.post("/organizations", json={"name": "Acme"})
    res = client.post("/organizations/invites", json={"emails": ["new@acme.dz"]})
    assert res.status_code == 200 and res.json()["results"][0]["status"] == "invited"
