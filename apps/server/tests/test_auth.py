ADA = {"email": "Ada@Example.com", "password": "correct-horse", "full_name": "Ada Lovelace"}


def register(client, **overrides):
    return client.post("/auth/register", json={**ADA, **overrides})


def test_register_sets_session_and_me_works(client):
    res = register(client)
    assert res.status_code == 201
    body = res.json()
    assert body["email"] == "ada@example.com" and body["joined_org"] is False
    assert "password" not in str(body)
    assert client.get("/auth/me").json()["id"] == body["id"]


def test_duplicate_email_is_409(client):
    register(client)
    res = register(client, email="ada@example.com")
    assert res.status_code == 409
    assert res.json()["error"]["code"] == 409


def test_short_password_is_422(client):
    res = register(client, password="short")
    assert res.status_code == 422
    assert "password" in res.json()["error"]["message"]


def test_me_without_cookie_is_401(client):
    assert client.get("/auth/me").status_code == 401


def test_login_logout(client):
    register(client)
    client.post("/auth/logout")
    assert client.get("/auth/me").status_code == 401

    assert client.post("/auth/login", json={"email": ADA["email"], "password": "wrong-pass"}).status_code == 401
    assert client.post("/auth/login", json={"email": ADA["email"], "password": ADA["password"]}).status_code == 200
    assert client.get("/auth/me").status_code == 200


def test_login_unknown_email_is_401(client):
    assert client.post("/auth/login", json={"email": "nobody@example.com", "password": "whatever1"}).status_code == 401


def test_change_password_and_profile(client):
    register(client)
    assert client.post("/auth/change-password", json={"current_password": "nope-nope", "new_password": "new-password"}).status_code == 400
    assert client.post("/auth/change-password", json={"current_password": ADA["password"], "new_password": "new-password"}).status_code == 200
    assert client.patch("/auth/me", json={"full_name": "  Countess  "}).json()["full_name"] == "Countess"


def test_login_and_register_answer_like_me(client):
    """The client caches these answers as the current user: without org_id its app shell sends a member of an org
    to onboarding, where creating an org fails with 409 "You already belong to an organisation"."""
    from helpers import signup

    org_id = signup(client)
    client.post("/auth/logout")
    res = client.post("/auth/login", json={"email": "admin@acme.dz", "password": "password123"})
    assert res.json()["org_id"] == org_id == client.get("/auth/me").json()["org_id"]
    assert client.patch("/auth/me", json={"full_name": "Ada"}).json()["org_id"] == org_id

    client.post("/organizations/invites", json={"emails": ["new@acme.dz"], "role": "member"})
    client.post("/auth/logout")
    res = client.post("/auth/register", json={"email": "new@acme.dz", "password": "password123", "full_name": "New"})
    assert res.json()["joined_org"] is True and res.json()["org_id"] == org_id


def test_bearer_token_auth_and_logout(client):
    reg = register(client)
    reg_body = reg.json()
    reg_token = reg_body["access_token"]
    assert reg_token

    # Authenticate without cookies using only Authorization: Bearer.
    client.cookies.clear()
    headers = {"Authorization": f"Bearer {reg_token}"}
    assert client.get("/auth/me").status_code == 401
    assert client.get("/auth/me", headers=headers).json()["id"] == reg_body["id"]

    # Create org and contract via Bearer token, plus stream dependency check via chat/jobs.
    org = client.post("/organizations", json={"name": "Word Addin Org"}, headers=headers)
    assert org.status_code == 201
    contract = client.post(
        "/contract/content",
        json={"file_name": "Word.docx", "content": "Article 1: Payment in 30 days."},
        headers=headers,
    )
    assert contract.status_code == 201

    # Invalid/malformed Bearer tokens are rejected.
    assert client.get("/auth/me", headers={"Authorization": "Bearer invalid-token"}).status_code == 401
    assert client.get("/auth/me", headers={"Authorization": "Basic abc"}).status_code == 401

    # Logout with Bearer token revokes that Redis session, and login issues a fresh token.
    assert client.post("/auth/logout", headers=headers).status_code == 200
    assert client.get("/auth/me", headers=headers).status_code == 401

    login_res = client.post("/auth/login", json={"email": ADA["email"], "password": ADA["password"]})
    assert login_res.status_code == 200
    login_token = login_res.json()["access_token"]
    assert login_token and login_token != reg_token

    client.cookies.clear()
    assert client.get("/auth/me", headers={"Authorization": f"Bearer {login_token}"}).json()["id"] == reg_body["id"]
    assert client.get("/contracts", headers={"Authorization": f"Bearer {login_token}"}).status_code == 200
