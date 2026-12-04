def test_health(client):
    assert client.get("/health").json() == {"status": "ok"}


def test_create_and_get_user(client):
    res = client.post("/users", json={"email": "A@Example.com", "name": "Ada"})
    assert res.status_code == 201
    user = res.json()
    assert user["email"] == "a@example.com"

    assert client.get(f"/users/{user['id']}").json() == user


def test_get_missing_user_returns_404(client):
    assert client.get("/users/999").status_code == 404


def test_create_user_rejects_invalid_email(client):
    assert client.post("/users", json={"email": "nope", "name": "Ada"}).status_code == 422
