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


def create_contract(client, name="Supply agreement", content="# Supply\n\nThe buyer pays in 60 days."):
    res = client.post("/contract/content", json={"file_name": name, "content": content, "category": "supply"})
    assert res.status_code == 201, res.text
    return res.json()
