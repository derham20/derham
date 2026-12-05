"""Encryption at rest (core/crypto.py) and key rotation (modules/security/rotation.py).

A dump of the database, the object store or Redis shows no contract; another organisation's key, a changed value or
a destroyed key opens nothing; rotations keep everything readable without losing an edit made meanwhile.
"""

import base64
import json
from uuid import UUID

import pytest
from sqlalchemy import text

from app.core import crypto
from app.core.config import settings
from app.core.crypto import CryptoError, OrgKeys
from app.modules.security import rotation
from helpers import create_contract, login, signup

SECRET = "Le salaire est de 987 654 DZD par mois"


def run(client, fn, *args):
    """On the app's own loop: the key store shares its database connections."""
    return client.portal.call(fn, *args)


async def _raw(query: str, **params):
    from app.core.database import engine

    async with engine.connect() as conn:
        return (await conn.execute(text(query), params)).all()


def raw(client, query: str, **params):
    return client.portal.call(lambda: _raw(query, **params))


def org_of(client) -> UUID:
    return UUID(client.get("/organizations/me").json()["id"])


def test_a_database_dump_shows_no_contract_and_the_app_reads_it_back(client):
    signup(client)
    c = create_contract(client, name="Payroll.pdf", content=f"# Salaire\n\n{SECRET}.")
    edited = client.patch(f"/contract/{c['_id']}", json={"content": f"# Salaire\n\n{SECRET}, net.",
                                                        "expected_version": c["version"]})
    assert edited.status_code == 200, edited.text
    assert SECRET in client.get(f"/contract/{c['_id']}").json()["content"]  # the app reads it as written

    dump = " ".join(str(v) for row in raw(client, "SELECT content, content_doc::text FROM contracts") for v in row)
    dump += " ".join(str(v) for row in raw(client, "SELECT content, content_doc::text FROM contract_versions")
                     for v in row)
    assert "987 654" not in dump and "enc1:" in dump  # only ciphertext at rest
    assert all(r[0] == "Payroll.pdf" for r in raw(client, "SELECT file_name FROM contracts"))  # names stay plain


def test_another_organisations_key_a_changed_value_or_a_moved_value_opens_nothing(client):
    signup(client)
    org = org_of(client)
    keys = run(client, crypto.org_keys, org)
    sealed = keys.seal(SECRET, "contracts.content")
    assert keys.open(sealed, "contracts.content") == SECRET

    other = OrgKeys(UUID(int=7), {1: crypto.new_key()}, 1)
    with pytest.raises(CryptoError):
        other.open(sealed, "contracts.content")  # another organisation's key
    with pytest.raises(CryptoError):
        OrgKeys(UUID(int=7), keys.keys, keys.current).open(sealed, "contracts.content")  # moved to another org
    with pytest.raises(CryptoError):
        keys.open(sealed, "contract_versions.content")  # moved to another column
    raw_bytes = bytearray(base64.urlsafe_b64decode(sealed[5:]))
    raw_bytes[-1] ^= 1
    with pytest.raises(CryptoError):
        keys.open("enc1:" + base64.urlsafe_b64encode(bytes(raw_bytes)).decode(), "contracts.content")  # changed


def test_redis_holds_no_contract_and_no_usable_session_token(client):
    from app.core.redis import redis
    from app.modules.jobs.store import create_job

    signup(client)
    org = org_of(client)
    job_id = run(client, create_job, org, "compliance_check")

    async def everything():
        out = {}
        async for key in redis.scan_iter("*"):
            out[key] = await redis.get(key) if await redis.type(key) == "string" else ""
        return out

    values = run(client, everything)
    assert values[f"job:{job_id}"].startswith("rc1:")  # job state sealed
    token = client.cookies.get(settings.session_cookie)
    assert token and not any(token in k or token in (v or "") for k, v in values.items())  # only its hash


def test_rotating_an_organisation_key_keeps_everything_readable_and_retires_the_old_one(client):
    signup(client)
    org = org_of(client)
    c = create_contract(client, name="Lease.pdf", content=f"# Bail\n\n{SECRET}.")
    old_cell = raw(client, "SELECT content FROM contracts WHERE id = :i", i=c["_id"])[0][0]
    assert crypto.sealed_version(old_cell) == 1

    out = run(client, rotation.rotate_org, org)
    assert out["new_version"] == 2 and out["retired"] == [1] and out["still_in_use"] == {}
    assert crypto.sealed_version(raw(client, "SELECT content FROM contracts WHERE id = :i", i=c["_id"])[0][0]) == 2
    assert SECRET in client.get(f"/contract/{c['_id']}").json()["content"]
    usage = run(client, rotation.usage, org)
    assert set(usage) <= {"v2", "file key v2"}

    # Retired, then destroyed: what it sealed (an old backup's copy) opens no more; today's data still does.
    assert run(client, rotation.destroy_retired, 0) == {str(org): [1]}
    crypto.forget()
    keys = run(client, crypto.org_keys, org)
    with pytest.raises(CryptoError):
        keys.open(old_cell, "contracts.content")
    assert SECRET in client.get(f"/contract/{c['_id']}").json()["content"]


def test_an_edit_during_a_rotation_is_never_lost(client):
    signup(client)
    org = org_of(client)
    c = create_contract(client, name="Supply.pdf", content="# Supply\n\nPaid in 60 days.")
    edits = []

    async def someone_edits():  # lands between the rotation's read and its write
        if not edits:
            edits.append(1)
            from app.core.database import engine
            from app.modules.contracts.repository import ContractRepository
            from app.generated.db.contracts import UpdateContractFieldsParams

            async with engine.begin() as conn:
                row = await ContractRepository(conn).get(UUID(c["_id"]), org)
                await ContractRepository(conn).update_fields(UpdateContractFieldsParams(
                    content="# Supply\n\nPaid in 30 days.", content_doc=None, file_name=None, category=None,
                    extraction=None, compliance=None, id=row.id, org_id=org, expected_version=row.version))

    rotation.before_write = someone_edits
    try:
        out = run(client, rotation.rotate_org, org)
    finally:
        rotation.before_write = None
    assert out["skipped_changed"] >= 1  # the rotation saw the change and didn't overwrite it
    assert "Paid in 30 days." in client.get(f"/contract/{c['_id']}").json()["content"]  # the edit stands


def test_a_new_master_key_rewraps_the_organisation_keys_and_the_old_one_can_go(client, monkeypatch):
    signup(client)
    org = org_of(client)
    c = create_contract(client, name="NDA.pdf", content=f"# NDA\n\n{SECRET}.")
    v2 = "v2:" + base64.b64encode(b"u" * 32).decode()
    monkeypatch.setattr(settings, "master_keys", f"{settings.master_keys},{v2}")
    moved = run(client, rotation.rotate_master)
    assert moved == {str(org): 1}
    assert raw(client, "SELECT kek_version FROM org_keys WHERE org_id = :o", o=org) == [("v2",)]

    monkeypatch.setattr(settings, "master_keys", v2)  # v1 removed from the environment
    crypto.forget()
    assert SECRET in client.get(f"/contract/{c['_id']}").json()["content"]


def test_existing_plain_data_is_encrypted_by_the_migration(client):
    signup(client)
    org = org_of(client)
    c = create_contract(client, name="Old.pdf", content="# Old\n\nWritten before encryption.")
    # As it was before the migration: plain text in the database.
    raw_plain = "# Old\n\nWritten before encryption."

    async def make_plain():
        from app.core.database import engine

        async with engine.begin() as conn:
            await conn.execute(text("UPDATE contracts SET content = :t WHERE id = :i"), {"t": raw_plain, "i": c["_id"]})

    run(client, make_plain)
    assert run(client, rotation.usage, org).get("plain")
    assert "Written before" in client.get(f"/contract/{c['_id']}").json()["content"]  # plain still reads
    out = run(client, rotation.encrypt_existing)
    assert out[str(org)]["resealed"] >= 1 and "plain" not in run(client, rotation.usage, org)
    assert "Written before" in client.get(f"/contract/{c['_id']}").json()["content"]
    login(client, "admin@acme.dz")
    log = raw(client, "SELECT action_type FROM activity_log WHERE org_id = :o", o=org)
    assert ("security.data_encrypted",) in log  # the migration is recorded


def test_the_keyring_refuses_bad_keys():
    with pytest.raises(CryptoError):
        crypto.parse_keyring("v1:" + base64.b64encode(b"short").decode())
    with pytest.raises(CryptoError):
        crypto.parse_keyring("one:" + base64.b64encode(b"x" * 32).decode())
    line = rotation.new_master_key()
    assert line.startswith("v2:") and len(base64.b64decode(line[3:])) == 32
    assert json.loads(json.dumps(line))


def test_an_edit_proposal_is_sealed_too(client):
    from app.core.database import engine
    from app.generated.db.edit_proposals import CreateEditProposalParams
    from app.modules.copilot.repository import ProposalRepository

    signup(client)
    org = org_of(client)
    c = create_contract(client, name="Sale.pdf", content=f"# Prix\n\n{SECRET}.")

    async def propose():
        async with engine.begin() as conn:
            return await ProposalRepository(conn).create(CreateEditProposalParams(
                contract_id=UUID(c["_id"]), org_id=org, session_id=None, requested_by=None, kind="replace",
                target=SECRET, new_text="Le salaire est de 1 000 000 DZD", rationale="Aligné sur la grille.",
                base_version=c["version"]))

    proposal = run(client, propose)
    assert proposal.target == SECRET  # the app reads it as written
    stored = raw(client, "SELECT target, new_text, rationale FROM edit_proposals WHERE id = :i", i=proposal.id)[0]
    assert all(v.startswith("enc1:") for v in stored) and "987 654" not in " ".join(stored)
    out = run(client, rotation.rotate_org, org)
    assert out["still_in_use"] == {}  # proposals re-sealed with the new key like the rest
