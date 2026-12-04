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

    async def fake_send(to, subject, text, html=None, images=None):
        sent.append({"to": to, "subject": subject, "text": text, "html": html, "images": images})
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
    assert "Amina Bensalem (admin@acme.dz)" in invited["text"] and "(new@acme.dz)" in invited["text"] and "https://app.derham.dz/register?email=new%40acme.dz&invite=1" in invited["text"]
    assert "Acme &lt;SARL&gt;" in invited["html"] and "Acme <SARL>" not in invited["html"]
    assert 'src="cid:logo"' in invited["html"] and invited["images"]["logo"].startswith(b"\x89PNG")
    assert added["subject"] == "Amina Bensalem added you to Acme <SARL> on Derham"
    assert "https://app.derham.dz/login?email=solo%40acme.dz" in added["text"]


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


def owner_with_member(client):
    """Owner of Acme, with member@acme.dz joined. Leaves the owner logged in."""
    register(client, "owner@acme.dz", "Owner")
    client.post("/organizations", json={"name": "Acme"})
    client.post("/organizations/invites", json={"emails": ["member@acme.dz"]})
    client.post("/auth/logout")
    register(client, "member@acme.dz", "Member")
    client.post("/auth/logout")
    client.post("/auth/login", json={"email": "owner@acme.dz", "password": "password123"})
    return {m["email"]: m for m in client.get("/organizations/members").json()}


def test_list_members(client):
    members = owner_with_member(client)
    assert {e: (m["role"], m["full_name"]) for e, m in members.items()} == {
        "owner@acme.dz": ("owner", "Owner"), "member@acme.dz": ("member", "Member")}


def test_owner_changes_a_role(client):
    member = owner_with_member(client)["member@acme.dz"]
    res = client.patch(f"/organizations/members/{member['user_id']}", json={"role": "legal"})
    assert res.status_code == 200 and res.json()["role"] == "legal"
    roles = {m["email"]: m["role"] for m in client.get("/organizations/members").json()}
    assert roles["member@acme.dz"] == "legal"
    assert client.patch(f"/organizations/members/{member['user_id']}", json={"role": "admin"}).status_code == 422


def test_owners_cannot_change_their_own_role(client):
    members = owner_with_member(client)
    owner, member = members["owner@acme.dz"], members["member@acme.dz"]
    res = client.patch(f"/organizations/members/{owner['user_id']}", json={"role": "member"})
    assert res.status_code == 409 and "your own role" in res.json()["error"]["message"]
    # Not even once there is a second owner: that owner has to do it.
    client.patch(f"/organizations/members/{member['user_id']}", json={"role": "owner"})
    assert client.patch(f"/organizations/members/{owner['user_id']}", json={"role": "member"}).status_code == 409
    client.post("/auth/logout")
    client.post("/auth/login", json={"email": "member@acme.dz", "password": "password123"})
    assert client.patch(f"/organizations/members/{owner['user_id']}", json={"role": "member"}).status_code == 200
    roles = {m["email"]: m["role"] for m in client.get("/organizations/members").json()}
    assert roles == {"owner@acme.dz": "member", "member@acme.dz": "owner"}


def test_owner_removes_a_member_but_not_themselves(client):
    members = owner_with_member(client)
    assert client.delete(f"/organizations/members/{members['owner@acme.dz']['user_id']}").status_code == 409
    res = client.delete(f"/organizations/members/{members['member@acme.dz']['user_id']}")
    assert res.json() == {"status": "removed"}
    assert [m["email"] for m in client.get("/organizations/members").json()] == ["owner@acme.dz"]
    assert client.delete(f"/organizations/members/{members['member@acme.dz']['user_id']}").status_code == 404

    client.post("/auth/logout")
    client.post("/auth/login", json={"email": "member@acme.dz", "password": "password123"})
    assert client.get("/organizations/me").status_code == 404  # free to join or create another org


def test_list_and_cancel_pending_invites(client):
    register(client, "owner@acme.dz")
    client.post("/organizations", json={"name": "Acme"})
    client.post("/organizations/invites", json={"emails": ["a@acme.dz", "b@acme.dz"], "role": "legal"})
    invites = client.get("/organizations/invites").json()
    assert [(i["email"], i["role"], i["invited_by"]) for i in invites] == [
        ("a@acme.dz", "legal", "owner@acme.dz"), ("b@acme.dz", "legal", "owner@acme.dz")]

    assert client.delete(f"/organizations/invites/{invites[0]['id']}").json() == {"status": "cancelled"}
    assert [i["email"] for i in client.get("/organizations/invites").json()] == ["b@acme.dz"]
    assert client.delete(f"/organizations/invites/{invites[0]['id']}").status_code == 404

    client.post("/auth/logout")
    assert register(client, "a@acme.dz")["joined_org"] is False  # a cancelled invite no longer joins


def test_only_owners_manage_the_team(client):
    members = owner_with_member(client)
    client.post("/auth/logout")
    client.post("/auth/login", json={"email": "member@acme.dz", "password": "password123"})
    owner_id = members["owner@acme.dz"]["user_id"]
    assert client.get("/organizations/members").status_code == 200
    assert client.get("/organizations/invites").status_code == 403
    assert client.patch(f"/organizations/members/{owner_id}", json={"role": "member"}).status_code == 403
    assert client.delete(f"/organizations/members/{owner_id}").status_code == 403


def test_another_orgs_members_and_invites_are_out_of_reach(client):
    members = owner_with_member(client)
    client.post("/organizations/invites", json={"emails": ["x@acme.dz"]})
    invite_id = client.get("/organizations/invites").json()[0]["id"]
    client.post("/auth/logout")
    register(client, "boss@corp.dz")
    client.post("/organizations", json={"name": "Corp"})
    member_id = members["member@acme.dz"]["user_id"]
    assert client.patch(f"/organizations/members/{member_id}", json={"role": "owner"}).status_code == 404
    assert client.delete(f"/organizations/members/{member_id}").status_code == 404
    assert client.delete(f"/organizations/invites/{invite_id}").status_code == 404


PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64


def test_owner_sets_the_org_picture_and_members_see_it(client):
    owner_with_member(client)
    assert client.get("/organizations/me").json()["avatar_url"] is None
    assert client.get("/organizations/me/avatar").status_code == 404

    res = client.put("/organizations/me/avatar", files={"file": ("logo.png", PNG, "image/png")})
    assert res.status_code == 200
    url = res.json()["avatar_url"]
    assert url.startswith("/organizations/me/avatar?v=") and client.get("/organizations/me").json()["avatar_url"] == url
    pic = client.get(url)
    assert pic.content == PNG and pic.headers["content-type"] == "image/png"

    again = client.put("/organizations/me/avatar", files={"file": ("logo.png", PNG, "image/png")}).json()["avatar_url"]
    assert again != url  # a new picture is a new URL, so browsers don't show the cached one

    client.post("/auth/logout")
    client.post("/auth/login", json={"email": "member@acme.dz", "password": "password123"})
    assert client.get("/organizations/me/avatar").content == PNG
    assert client.put("/organizations/me/avatar", files={"file": ("x.png", PNG, "image/png")}).status_code == 403
    assert client.delete("/organizations/me/avatar").status_code == 403


def test_the_org_picture_must_be_a_small_image(client):
    register(client, "owner@acme.dz")
    client.post("/organizations", json={"name": "Acme"})
    fake = client.put("/organizations/me/avatar", files={"file": ("logo.png", b"<svg onload=alert(1)>", "image/png")})
    assert fake.status_code == 415  # judged by its bytes, not its name or declared type
    big = client.put("/organizations/me/avatar", files={"file": ("big.png", PNG + b"\x00" * 2 * 1024 * 1024, "image/png")})
    assert big.status_code == 413


def test_owner_removes_the_org_picture(client):
    register(client, "owner@acme.dz")
    client.post("/organizations", json={"name": "Acme"})
    client.put("/organizations/me/avatar", files={"file": ("logo.png", PNG, "image/png")})
    assert client.delete("/organizations/me/avatar").json()["avatar_url"] is None
    assert client.get("/organizations/me").json()["avatar_url"] is None
    assert client.get("/organizations/me/avatar").status_code == 404
