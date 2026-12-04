def register(client, email, name="User"):
    res = client.post("/auth/register", json={"email": email, "password": "password123", "full_name": name})
    assert res.status_code == 201, res.text
    return res.json()


def test_create_org_makes_creator_admin(client):
    register(client, "admin@acme.dz")
    assert client.get("/organizations/me").status_code == 404
    assert client.get("/auth/me").json()["org_id"] is None

    res = client.post("/organizations", json={"name": "  Acme  "})
    assert res.status_code == 201
    org = res.json()
    assert org["name"] == "Acme" and org["role"] == "admin"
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
    assert me_org["id"] == org["id"] and me_org["role"] == "editor"


def test_invite_existing_orgless_user_adds_them(client):
    register(client, "solo@acme.dz")
    client.post("/auth/logout")
    register(client, "admin@acme.dz")
    client.post("/organizations", json={"name": "Acme"})
    res = client.post("/organizations/invites", json={"emails": ["solo@acme.dz"], "role": "viewer"})
    assert res.json()["results"] == [{"email": "solo@acme.dz", "status": "added"}]


def test_only_admins_invite(client):
    register(client, "admin@acme.dz")
    client.post("/organizations", json={"name": "Acme"})
    client.post("/organizations/invites", json={"emails": ["viewer@acme.dz"], "role": "viewer"})
    client.post("/auth/logout")
    register(client, "viewer@acme.dz")
    res = client.post("/organizations/invites", json={"emails": ["x@acme.dz"]})
    assert res.status_code == 403


def test_orgless_user_cannot_invite(client):
    register(client, "solo@acme.dz")
    assert client.post("/organizations/invites", json={"emails": ["x@acme.dz"]}).status_code == 403
