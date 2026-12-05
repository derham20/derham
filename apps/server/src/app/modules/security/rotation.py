"""Key rotation and the encryption of existing data (core/crypto.py), without downtime.

    python -m app.modules.security.rotation new-master-key        a new master key line to add to MASTER_KEYS
    python -m app.modules.security.rotation status                which key versions are in use, and by how much
    python -m app.modules.security.rotation encrypt-existing      seal everything not sealed yet (data and files)
    python -m app.modules.security.rotation rotate-master         re-wrap every organisation key with the newest master key
    python -m app.modules.security.rotation rotate-org [ORG_ID]   a new data key for one organisation (or all): re-seals
    python -m app.modules.security.rotation destroy-retired [--days N]   destroy retired keys nothing uses any more

How each stays safe:
- rotate-master touches only org_keys (one row per organisation): the data is untouched. Remove the old master
  version from MASTER_KEYS once `status` shows nothing wrapped by it.
- rotate-org adds a key version (new writes use it at once), then re-seals the organisation's rows in batches:
  each row is written back only if it hasn't changed since it was read (an edit meanwhile is never lost; the row is
  simply re-sealed on the next pass). Files aren't rewritten: their own keys are re-wrapped. When nothing uses the
  old version, it is retired (kept to read old backups until destroy-retired).
- after each batch a sample is opened again with the new key; every rotation goes to the activity log (versions
  and counts, never a key).
- after a leaked master key: rotate-master AND rotate-org for every organisation (the old master key plus an old
  dump would otherwise still open the old organisation keys).
"""

import argparse
import asyncio
import base64
import json
import os
from dataclasses import dataclass, field
from typing import Any
from uuid import UUID

from sqlalchemy import text

from app.core import crypto
from app.core.crypto import OrgKeys, sealed_version
from app.core.database import engine
from app.generated.db.keys import AsyncQuerier as Keys

BATCH = 200
# Tests only: runs between reading a batch and writing it back (where a person's edit can land).
before_write: Any = None
PASSES = 5  # re-seal passes before giving up on rows that keep changing under us

# (table, primary key, columns, JSON columns, how to find the organisation's rows). Same "where" names as the
# repositories (contracts/repository.py, chat/repository.py): a value is bound to its table and column.
TABLES: list[tuple[str, str, tuple[str, ...], tuple[str, ...], str]] = [
    ("contracts", "id", ("content", "executive_summary", "recommendation"),
     ("content_doc", "clauses", "findings", "metrics", "profile", "analysis_cache"),
     "SELECT t.id, {cols} FROM contracts t WHERE t.org_id = :org AND t.id > :after ORDER BY t.id LIMIT :n"),
    ("contract_versions", "id", ("content",), ("content_doc",),
     "SELECT t.id, {cols} FROM contract_versions t JOIN contracts c ON c.id = t.contract_id "
     "WHERE c.org_id = :org AND t.id > :after ORDER BY t.id LIMIT :n"),
    ("chat_sessions", "id", ("title",), (),
     "SELECT t.id, {cols} FROM chat_sessions t WHERE t.org_id = :org AND t.id > :after ORDER BY t.id LIMIT :n"),
    ("edit_proposals", "id", ("target", "new_text", "rationale", "applied_text"), (),
     "SELECT t.id, {cols} FROM edit_proposals t WHERE t.org_id = :org AND t.id > :after ORDER BY t.id LIMIT :n"),
    ("chat_messages", "id", ("content",), ("tool_calls",),
     "SELECT t.id, {cols} FROM chat_messages t JOIN chat_sessions s ON s.id = t.session_id "
     "WHERE s.org_id = :org AND t.id > :after ORDER BY t.id LIMIT :n"),
]


@dataclass
class Tally:
    resealed: int = 0
    skipped_changed: int = 0  # changed under us: re-sealed on the next pass
    files_sealed: int = 0
    file_keys_rewrapped: int = 0
    by_version: dict[str, int] = field(default_factory=dict)


def _needs(value: Any, target: int) -> bool:
    """A value to (re)seal: one sealed by another version, or a non-empty one not sealed yet."""
    if _empty(value):
        return False
    return sealed_version(value) != target


def _empty(value: Any) -> bool:
    # JSON columns come back parsed here (a sealed one as the "enc1:..." string itself).
    return value is None or value == [] or value == {} or (isinstance(value, str) and value in ("", "null", "[]", "{}", '""'))


def _reseal_text(keys: OrgKeys, value: str, where: str, target: int) -> str:
    return keys.seal(keys.open(value, where), where, target) or value


def _reseal_json(keys: OrgKeys, value: Any, where: str, target: int) -> str:
    plain = keys.open_json(value, where)
    plain_text = plain if isinstance(plain, str) else json.dumps(plain, ensure_ascii=False)
    return json.dumps(keys.seal(plain_text, where, target))


def _reseal_review(keys: OrgKeys, review: Any, target: int) -> str | None:
    """A review's notes (the rest stays readable: access rules use reviewer_id). Returns the review as JSON text."""
    data = json.loads(review) if isinstance(review, str) else review
    if not isinstance(data, dict):
        return None
    notes = [("contracts.review.note", data.get("note"))] + [
        ("contracts.review.request", r.get("note")) for r in data.get("clause_requests") or []]
    if not any(_needs(v, target) for _, v in notes):
        return None
    out = dict(data)
    if data.get("note"):
        out["note"] = _reseal_text(keys, data["note"], "contracts.review.note", target)
    out["clause_requests"] = [{**r, "note": _reseal_text(keys, r["note"], "contracts.review.request", target)}
                              if r.get("note") else r for r in data.get("clause_requests") or []]
    return json.dumps(out, ensure_ascii=False)


async def _reseal_table(keys: OrgKeys, target: int, table: str, columns: tuple[str, ...], jsons: tuple[str, ...],
                        select: str, tally: Tally) -> None:
    cols = list(columns) + list(jsons) + (["review"] if table == "contracts" else [])
    query = text(select.format(cols=", ".join(f"t.{c}" for c in cols)))
    after: Any = "00000000-0000-0000-0000-000000000000" if table != "chat_messages" else 0
    while True:
        async with engine.connect() as conn:
            rows = (await conn.execute(query, {"org": keys.org_id, "after": after, "n": BATCH})).mappings().all()
        if not rows:
            return
        after = rows[-1]["id"]
        if before_write:
            await before_write()
        async with engine.begin() as conn:
            for row in rows:
                for col in cols:
                    old = row[col]
                    if col == "review":
                        new = _reseal_review(keys, old, target) if old else None
                    elif not _needs(old, target):
                        new = None
                    else:
                        new = _reseal_json(keys, old, f"{table}.{col}", target) if col in jsons \
                            else _reseal_text(keys, old, f"{table}.{col}", target)
                    if new is None:
                        continue
                    is_json = col in jsons or col == "review"
                    cast = "jsonb" if is_json else "text"
                    # Compare-and-swap: written only if the value is still the one read.
                    done = await conn.execute(
                        text(f"UPDATE {table} SET {col} = CAST(:new AS {cast}) "
                             f"WHERE id = :id AND {col} = CAST(:old AS {cast})"),
                        {"new": new, "id": row["id"], "old": json.dumps(old, ensure_ascii=False) if is_json else old})
                    if done.rowcount:
                        tally.resealed += 1
                    else:
                        tally.skipped_changed += 1
        # Check: the batch's last row opens with the keys (it would raise otherwise).
        async with engine.connect() as conn:
            check = (await conn.execute(
                text(f"SELECT {', '.join(cols)} FROM {table} WHERE id = :id"), {"id": after})).mappings().first()
        if check:
            for col in cols:
                if col in jsons:
                    keys.open_json(check[col], f"{table}.{col}")
                elif col != "review":
                    keys.open(check[col], f"{table}.{col}")


async def _files(keys: OrgKeys, target: int, tally: Tally) -> None:
    """Files not sealed yet are sealed (read, then stored again); sealed ones keep their bytes and only their own
    key is re-wrapped with the target organisation key."""
    from app.core import storage

    for key in await asyncio.to_thread(storage.list_keys, f"{keys.org_id}/"):
        blob = await storage.get_stored(key)
        if not blob.startswith(crypto.OBJECT_MAGIC):
            await storage.put_file(key, blob, "application/octet-stream")
            tally.files_sealed += 1
    async with engine.begin() as conn:
        q = Keys(conn)
        stale = [r async for r in q.list_object_keys(org_id=keys.org_id, current_version=target)]
        for r in stale:
            secret = crypto.unwrap(keys.keys[r.key_version], bytes(r.wrapped), crypto.object_key_aad(r.storage_key))
            rewrapped = crypto.wrap(keys.keys[target], secret, crypto.object_key_aad(r.storage_key))
            tally.file_keys_rewrapped += await q.rewrap_object_key(
                new_version=target, wrapped=memoryview(rewrapped), storage_key=r.storage_key,
                old_version=r.key_version)


async def reseal_org(org_id: UUID, *, files: bool = True) -> Tally:
    """Everything of the organisation sealed with its current key (and what isn't sealed yet, sealed)."""
    crypto.forget(org_id)
    keys = await crypto.org_keys(org_id)
    tally = Tally()
    for _ in range(PASSES):
        before = tally.skipped_changed
        for table, _pk, columns, jsons, select in TABLES:
            await _reseal_table(keys, keys.current, table, columns, jsons, select, tally)
        if tally.skipped_changed == before:
            break
    if files:
        await _files(keys, keys.current, tally)
    return tally


async def usage(org_id: UUID) -> dict[str, int]:
    """How many values each key version seals ("plain" for those not sealed yet)."""
    counts: dict[str, int] = {}
    for table, _pk, columns, jsons, select in TABLES:
        cols = list(columns) + list(jsons) + (["review"] if table == "contracts" else [])
        after: Any = "00000000-0000-0000-0000-000000000000" if table != "chat_messages" else 0
        query = text(select.format(cols=", ".join(f"t.{c}" for c in cols)))
        while True:
            async with engine.connect() as conn:
                rows = (await conn.execute(query, {"org": org_id, "after": after, "n": BATCH})).mappings().all()
            if not rows:
                break
            after = rows[-1]["id"]
            for row in rows:
                values = [row[c] for c in cols if c != "review"]
                review = row.get("review")
                if review:
                    data = json.loads(review) if isinstance(review, str) else review
                    values += [data.get("note")] + [r.get("note") for r in data.get("clause_requests") or []]
                for v in values:
                    if _empty(v):
                        continue
                    version = sealed_version(v)
                    name = f"v{version}" if version is not None else "plain"
                    counts[name] = counts.get(name, 0) + 1
    async with engine.connect() as conn:
        for r in (await conn.execute(text("SELECT key_version, count(*) FROM object_keys WHERE org_id = :o "
                                          "GROUP BY key_version"), {"o": org_id})).all():
            counts[f"file key v{r[0]}"] = r[1]
    return counts


async def _log(org_id: UUID, action: str, metadata: dict[str, Any]) -> None:
    from app.modules.activity.service import log_activity

    async with engine.begin() as conn:
        await log_activity(conn, org_id=org_id, actor_id=None, action_type=action, target_type="organization",
                           target_id=str(org_id), metadata=metadata)


async def _org_ids() -> list[UUID]:
    async with engine.connect() as conn:
        return [r[0] for r in (await conn.execute(text("SELECT id FROM organizations ORDER BY created_at"))).all()]


# ---------- the commands ----------

def new_master_key() -> str:
    """The next master key line: add it to MASTER_KEYS (keep the old ones until `status` shows they're unused)."""
    ring = crypto.parse_keyring(os.environ.get("MASTER_KEYS", "") or crypto.settings.master_keys)
    nxt = max((int(v[1:]) for v in ring), default=0) + 1
    return f"v{nxt}:{base64.b64encode(crypto.new_key()).decode()}"


async def encrypt_existing() -> dict[str, Any]:
    out = {}
    for org_id in await _org_ids():
        tally = await reseal_org(org_id)
        out[str(org_id)] = vars(tally)
        if tally.resealed or tally.files_sealed:
            await _log(org_id, "security.data_encrypted", {"values": tally.resealed, "files": tally.files_sealed})
    return out


async def rotate_master() -> dict[str, int]:
    """Every organisation key wrapped by the newest master key. The data isn't touched."""
    version, kek = crypto.current_master()
    moved: dict[str, int] = {}
    async with engine.begin() as conn:
        q = Keys(conn)
        for r in [r async for r in q.list_all_org_keys()]:
            if r.kek_version == version:
                continue
            aad = crypto.org_key_aad(r.org_id, r.version)
            secret = crypto.unwrap(crypto.master(r.kek_version), bytes(r.wrapped), aad)
            await q.rewrap_org_key(org_id=r.org_id, version=r.version, kek_version=version,
                                   wrapped=memoryview(crypto.wrap(kek, secret, aad)))
            moved[str(r.org_id)] = moved.get(str(r.org_id), 0) + 1
    crypto.forget()
    for org_id, n in moved.items():
        await _log(UUID(org_id), "security.master_key_rotated", {"to": version, "keys_rewrapped": n})
    return moved


async def rotate_org(org_id: UUID) -> dict[str, Any]:
    """A new data key: new writes use it at once; then the organisation's data is re-sealed with it, and the old
    versions are retired once nothing uses them."""
    keys = await crypto.org_keys(org_id)  # creates the first one if needed
    new_version = max(keys.keys) + 1
    kek_version, kek = crypto.current_master()
    async with engine.begin() as conn:
        await Keys(conn).insert_org_key(org_id=org_id, version=new_version, kek_version=kek_version,
                                        wrapped=memoryview(crypto.wrap(kek, crypto.new_key(),
                                                                       crypto.org_key_aad(org_id, new_version))))
    tally = await reseal_org(org_id)
    left = {k: v for k, v in (await usage(org_id)).items() if k not in (f"v{new_version}", f"file key v{new_version}")}
    retired = []
    if not left:
        async with engine.begin() as conn:
            for old in keys.keys:
                await Keys(conn).retire_org_key(org_id=org_id, version=old)
                retired.append(old)
    crypto.forget(org_id)
    result = {"new_version": new_version, **vars(tally), "retired": retired, "still_in_use": left}
    await _log(org_id, "security.org_key_rotated", {"to": new_version, "values": tally.resealed,
                                                     "file_keys": tally.file_keys_rewrapped, "retired": retired})
    return result


async def destroy_retired(days: int) -> dict[str, list[int]]:
    """Destroy keys retired more than `days` ago (after backups that need them have expired) and unused: what
    they sealed, in any old backup, can't be opened any more."""
    destroyed: dict[str, list[int]] = {}
    async with engine.connect() as conn:
        rows = (await conn.execute(text(
            "SELECT org_id, version FROM org_keys WHERE retired_at IS NOT NULL "
            "AND retired_at < now() - make_interval(days => :d)"), {"d": days})).all()
    for org_id, version in rows:
        if f"v{version}" in await usage(org_id) or f"file key v{version}" in await usage(org_id):
            continue
        async with engine.begin() as conn:
            if await Keys(conn).destroy_org_key(org_id=org_id, version=version):
                destroyed.setdefault(str(org_id), []).append(version)
        await _log(org_id, "security.org_key_destroyed", {"version": version})
    crypto.forget()
    return destroyed


async def status() -> dict[str, Any]:
    out: dict[str, Any] = {"master_keys": sorted(crypto.parse_keyring(crypto.settings.master_keys))}
    async with engine.connect() as conn:
        rows = (await conn.execute(text("SELECT org_id, version, kek_version, retired_at FROM org_keys "
                                        "ORDER BY org_id, version"))).all()
    by_org: dict[str, Any] = {}
    for org_id, version, kek_version, retired_at in rows:
        by_org.setdefault(str(org_id), {"keys": []})["keys"].append(
            {"version": version, "wrapped_by": kek_version, "retired": bool(retired_at)})
    for org_id in await _org_ids():
        by_org.setdefault(str(org_id), {"keys": []})["values"] = await usage(org_id)
    out["organisations"] = by_org
    return out


def main() -> None:
    parser = argparse.ArgumentParser(prog="python -m app.modules.security.rotation")
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("new-master-key")
    sub.add_parser("status")
    sub.add_parser("encrypt-existing")
    sub.add_parser("rotate-master")
    org = sub.add_parser("rotate-org")
    org.add_argument("org_id", nargs="?", help="one organisation (default: all)")
    destroy = sub.add_parser("destroy-retired")
    destroy.add_argument("--days", type=int, default=35, help="retired at least this long ago (default 35)")
    args = parser.parse_args()

    if args.command == "new-master-key":
        print(new_master_key())
        return

    async def run() -> Any:
        if args.command == "status":
            return await status()
        if args.command == "encrypt-existing":
            return await encrypt_existing()
        if args.command == "rotate-master":
            return await rotate_master()
        if args.command == "rotate-org":
            ids = [UUID(args.org_id)] if args.org_id else await _org_ids()
            return {str(i): await rotate_org(i) for i in ids}
        return await destroy_retired(args.days)

    print(json.dumps(asyncio.run(run()), indent=2, default=str))


if __name__ == "__main__":
    main()
