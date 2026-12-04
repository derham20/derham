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
