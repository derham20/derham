---
name: backend-crud
description: Add a new CRUD resource to the FastAPI + sqlc backend in apps/server (SQL schema, sqlc queries, repository, service, router, tests). Use when asked to "add a <thing> endpoint", "new table", "new resource", or "CRUD for X" on the backend. Pairs with frontend-crud to wire it into the React client.
---

# Backend CRUD (apps/server)

Stack: FastAPI · sqlc (Python plugin, async SQLAlchemy Core) · uv · Postgres. The `users` module is the reference implementation: copy its shape, don't invent a new one.

Below, `<feature>` is plural snake_case (`invoices`), `<Item>` is the singular PascalCase (`Invoice`).

## Flow

```
HTTP → modules/<feature>/router.py   (status codes, 404s, Depends)
     → modules/<feature>/service.py  (business rules, returns schemas)
     → modules/<feature>/repository.py (wraps sqlc AsyncQuerier only)
     → generated/db/<feature>.py     (sqlc output, never edit)
```

One DB transaction per request comes from `get_conn` (`core/database.py`): it commits on success and rolls back on any exception. Any `IntegrityError` (unique, FK) is turned into a 409 by `main.py`. Don't commit or catch it yourself.

## Steps

### 1. Schema: `sql/schema/<feature>.sql`

```sql
CREATE TABLE invoices (
    id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title      TEXT NOT NULL,
    amount     NUMERIC(12, 2) NOT NULL CHECK (amount >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX invoices_user_id_idx ON invoices (user_id);
```

Files load in alphabetical order (sqlc and Postgres init both do this), so a table must sort after anything it references. Prefix with numbers (`10_users.sql`, `20_invoices.sql`) once you have foreign keys.

Postgres only applies `sql/schema` when its volume is new. After any schema change: `docker compose down -v && docker compose up --build`. **This wipes local data.** It's fine in dev; production needs a migration tool.

### 2. Queries: `sql/queries/<feature>.sql`

```sql
-- name: ListInvoices :many
SELECT * FROM invoices ORDER BY id DESC LIMIT $1 OFFSET $2;

-- name: GetInvoice :one
SELECT * FROM invoices WHERE id = $1;

-- name: CreateInvoice :one
INSERT INTO invoices (user_id, title, amount) VALUES ($1, $2, $3) RETURNING *;

-- name: UpdateInvoice :one
UPDATE invoices
SET title      = COALESCE(sqlc.narg('title'), title),
    amount     = COALESCE(sqlc.narg('amount'), amount),
    updated_at = now()
WHERE id = sqlc.arg('id')
RETURNING *;

-- name: DeleteInvoice :execrows
DELETE FROM invoices WHERE id = $1;
```

- `sqlc.narg` makes the parameter nullable, which gives a partial update (PATCH).
- `:execrows` returns the affected row count, so a delete can 404 when nothing matched.
- Always `ORDER BY` + `LIMIT` on lists. Never return an unbounded table.

### 3. Generate

```sh
cd apps/server && sqlc generate
```

This writes `src/app/generated/db/{models,<feature>}.py`. Commit it (the Docker build doesn't run sqlc). Open the generated file to check the exact method names and keyword args before writing the repository.

### 4. `modules/<feature>/schemas.py`

Validation lives here, at the trust boundary.

```python
from datetime import datetime
from decimal import Decimal

from pydantic import BaseModel, ConfigDict, Field


class InvoiceCreate(BaseModel):
    user_id: int
    title: str = Field(min_length=1, max_length=200)
    amount: Decimal = Field(ge=0, max_digits=12, decimal_places=2)


class InvoiceUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=200)
    amount: Decimal | None = Field(default=None, ge=0, max_digits=12, decimal_places=2)


class InvoiceOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    user_id: int
    title: str
    amount: Decimal
    created_at: datetime
    updated_at: datetime
```

Money is `NUMERIC` in SQL and `Decimal` in Python, never float.

### 5. `modules/<feature>/repository.py`

This is a thin wrapper and nothing else. The service never imports `generated` directly.

```python
from sqlalchemy.ext.asyncio import AsyncConnection

from app.generated.db import models
from app.generated.db.invoices import AsyncQuerier


class InvoiceRepository:
    def __init__(self, conn: AsyncConnection):
        self.q = AsyncQuerier(conn)

    async def list(self, limit: int, offset: int) -> list[models.Invoice]:
        return [row async for row in self.q.list_invoices(limit=limit, offset=offset)]

    async def get(self, invoice_id: int) -> models.Invoice | None:
        return await self.q.get_invoice(id=invoice_id)

    async def create(self, user_id: int, title: str, amount) -> models.Invoice | None:
        return await self.q.create_invoice(user_id=user_id, title=title, amount=amount)

    async def update(self, invoice_id: int, title, amount) -> models.Invoice | None:
        return await self.q.update_invoice(id=invoice_id, title=title, amount=amount)

    async def delete(self, invoice_id: int) -> int:
        return await self.q.delete_invoice(id=invoice_id)
```

`:many` queries come back as an async iterator, so collect them into a list as shown. Match the arg names to the generated signature.

### 6. `modules/<feature>/service.py`

```python
from app.modules.invoices.repository import InvoiceRepository
from app.modules.invoices.schemas import InvoiceCreate, InvoiceOut, InvoiceUpdate


class InvoiceService:
    def __init__(self, repo: InvoiceRepository):
        self.repo = repo

    async def list(self, limit: int, offset: int) -> list[InvoiceOut]:
        return [InvoiceOut.model_validate(r) for r in await self.repo.list(limit, offset)]

    async def get(self, invoice_id: int) -> InvoiceOut | None:
        row = await self.repo.get(invoice_id)
        return InvoiceOut.model_validate(row) if row else None

    async def create(self, data: InvoiceCreate) -> InvoiceOut:
        return InvoiceOut.model_validate(await self.repo.create(**data.model_dump()))

    async def update(self, invoice_id: int, data: InvoiceUpdate) -> InvoiceOut | None:
        row = await self.repo.update(invoice_id, data.title, data.amount)
        return InvoiceOut.model_validate(row) if row else None

    async def delete(self, invoice_id: int) -> bool:
        return await self.repo.delete(invoice_id) > 0
```

Return `None`/`False` for "not found". The router turns that into a 404. The service doesn't raise `HTTPException`.

### 7. `modules/<feature>/router.py`

```python
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, status

from app.api.dependencies import DbConn
from app.modules.invoices.repository import InvoiceRepository
from app.modules.invoices.schemas import InvoiceCreate, InvoiceOut, InvoiceUpdate
from app.modules.invoices.service import InvoiceService

router = APIRouter(prefix="/invoices", tags=["invoices"])


def get_invoice_service(conn: DbConn) -> InvoiceService:
    return InvoiceService(InvoiceRepository(conn))


Service = Annotated[InvoiceService, Depends(get_invoice_service)]
NOT_FOUND = HTTPException(status.HTTP_404_NOT_FOUND, "Invoice not found")


@router.get("", response_model=list[InvoiceOut])
async def list_invoices(
    service: Service,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
):
    return await service.list(limit, offset)


@router.get("/{invoice_id}", response_model=InvoiceOut)
async def get_invoice(invoice_id: int, service: Service):
    invoice = await service.get(invoice_id)
    if invoice is None:
        raise NOT_FOUND
    return invoice


@router.post("", response_model=InvoiceOut, status_code=status.HTTP_201_CREATED)
async def create_invoice(data: InvoiceCreate, service: Service):
    return await service.create(data)


@router.patch("/{invoice_id}", response_model=InvoiceOut)
async def update_invoice(invoice_id: int, data: InvoiceUpdate, service: Service):
    invoice = await service.update(invoice_id, data)
    if invoice is None:
        raise NOT_FOUND
    return invoice


@router.delete("/{invoice_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_invoice(invoice_id: int, service: Service):
    if not await service.delete(invoice_id):
        raise NOT_FOUND
```

Status codes the frontend relies on: 201 create, 204 delete, 404 missing, 409 conflict, 422 validation.

### 8. Register: `src/app/api/router.py`

```python
from app.modules.invoices.router import router as invoices_router
api_router.include_router(invoices_router)
```

### 9. Tests: `tests/test_<feature>.py`

Override the service dependency with an in-memory fake repo, the same way `tests/conftest.py` does for users. The tests need no database. Cover at least: create → 201, get → 200, missing → 404, invalid body → 422, delete → 204 then 404.

```python
@pytest.fixture
def invoices_client():
    repo = FakeInvoiceRepository()  # same method names as InvoiceRepository
    app.dependency_overrides[get_invoice_service] = lambda: InvoiceService(repo)
    yield TestClient(app)
    app.dependency_overrides.clear()
```

## Verify

```sh
cd apps/server && uv run pytest
docker compose down -v && docker compose up --build   # from repo root, after schema changes
# then try it: http://localhost:8000/docs
```

## Rules

- Never edit `src/app/generated/`. Change the SQL and re-run `sqlc generate`.
- All SQL lives in `sql/queries`, never in Python strings.
- No auth exists yet. Don't fake it. Note what still needs protecting once it exists.
- New env var: add it to `core/config.py` `Settings`, the root `.env.example`, and `docker-compose.yaml` if the container needs a different value.

## Next

Wire it into the client with the **frontend-crud** skill. The `<Item>Out` schema here is the TypeScript type there.
