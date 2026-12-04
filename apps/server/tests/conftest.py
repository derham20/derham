from datetime import UTC, datetime
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.modules.users.router import get_user_service
from app.modules.users.service import UserService


class FakeUserRepository:
    """In-memory stand-in for UserRepository so tests run without Postgres."""

    def __init__(self):
        self.rows: dict[int, SimpleNamespace] = {}

    async def get(self, user_id: int):
        return self.rows.get(user_id)

    async def create(self, email: str, name: str):
        row = SimpleNamespace(id=len(self.rows) + 1, email=email, name=name, created_at=datetime.now(UTC))
        self.rows[row.id] = row
        return row


@pytest.fixture
def client():
    repo = FakeUserRepository()
    app.dependency_overrides[get_user_service] = lambda: UserService(repo)
    yield TestClient(app)
    app.dependency_overrides.clear()
