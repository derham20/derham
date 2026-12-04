def signup(client, email="admin@acme.dz", org="Acme"):
    """Register + create an org (as owner). Returns the org id."""
    res = client.post("/auth/register", json={"email": email, "password": "password123", "full_name": "Test User"})
    assert res.status_code == 201, res.text
    if org is None:
        return None
    res = client.post("/organizations", json={"name": org})
    assert res.status_code == 201, res.text
    return res.json()["id"]


def add_member(client, email, role):
    """Invite `email` with `role` from the logged-in owner, then log in as the new member."""
    client.post("/organizations/invites", json={"emails": [email], "role": role})
    client.post("/auth/logout")
    signup(client, email, org=None)


def login(client, email):
    client.post("/auth/logout")
    res = client.post("/auth/login", json={"email": email, "password": "password123"})
    assert res.status_code == 200, res.text


def share_with(client, contract_id, email, owner="admin@acme.dz"):
    """The owner assigns `contract_id` to `email` (FR-ACC-01), then `email` is logged in."""
    login(client, owner)
    member_id = next(m["user_id"] for m in client.get("/organizations/members").json() if m["email"] == email)
    res = client.put(f"/contract/{contract_id}/assignees", json={"user_ids": [member_id]})
    assert res.status_code == 200, res.text
    login(client, email)


def create_contract(client, name="Supply agreement", content="# Supply\n\nThe buyer pays in 60 days."):
    res = client.post("/contract/content", json={"file_name": name, "content": content, "category": "supply"})
    assert res.status_code == 201, res.text
    return res.json()
