"""Encryption at rest: what a database dump, a backup, a stolen disk or the object store gives away is ciphertext.

Keys, in three levels:
- master keys (MASTER_KEYS, in the server's environment only: never in the database, git or backups), versioned
  ("v1:<base64 32 bytes>,v2:..."); the newest seals, the older ones still open what they sealed;
- one data key per organisation and version (org_keys), stored only wrapped by a master key;
- one key per stored file (object_keys), wrapped by its organisation's data key.

Everything is AES-256-GCM (the `cryptography` library, no home-made cryptography): a fresh random nonce each time,
and authenticated, so a changed value fails to open. The "associated data" binds each value to where it belongs
(organisation, table and column; a file to its storage key): moved elsewhere, it doesn't open. Every sealed value
says which key version sealed it, so keys rotate without downtime (modules/security/rotation.py).

Text and JSON columns hold "enc1:<base64(version | nonce | ciphertext)>" (a JSON column: that string as JSON). An
empty value stays empty, and a value not sealed yet (before the migration) is read as it is.
"""

import base64
import hashlib
import json
import os
import struct
import time
from dataclasses import dataclass
from typing import Any
from uuid import UUID

from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from cryptography.hazmat.primitives import hashes

from app.core.config import settings

PREFIX = "enc1:"
OBJECT_MAGIC = b"DRHMENC1"
CACHE_PREFIX = "rc1:"
NONCE = 12
KEY_BYTES = 32
ORG_KEY_TTL = 300.0  # seconds an unwrapped organisation key stays in this process's memory


class CryptoError(Exception):
    """A key is missing or a value doesn't open (wrong key, or changed)."""


# ---------- master keys ----------

def parse_keyring(spec: str) -> dict[str, bytes]:
    """'v1:<base64>,v2:<base64>' -> {'v1': key, 'v2': key}. Each key is 32 random bytes."""
    ring: dict[str, bytes] = {}
    for part in (p.strip() for p in spec.split(",") if p.strip()):
        version, _, encoded = part.partition(":")
        if not version.startswith("v") or not version[1:].isdigit():
            raise CryptoError(f"MASTER_KEYS: '{version}' isn't a version like v1")
        try:
            key = base64.b64decode(encoded, validate=True)
        except ValueError as exc:
            raise CryptoError(f"MASTER_KEYS: {version} isn't valid base64") from exc
        if len(key) != KEY_BYTES:
            raise CryptoError(f"MASTER_KEYS: {version} must be {KEY_BYTES} bytes")
        ring[version] = key
    return ring


def _ring() -> dict[str, bytes]:
    ring = parse_keyring(settings.master_keys)
    if not ring:
        raise CryptoError("No master key: set MASTER_KEYS (python -m app.modules.security.rotation new-master-key)")
    return ring


def current_master() -> tuple[str, bytes]:
    ring = _ring()
    version = max(ring, key=lambda v: int(v[1:]))
    return version, ring[version]


def master(version: str) -> bytes:
    ring = _ring()
    if version not in ring:
        raise CryptoError(f"Master key {version} isn't in MASTER_KEYS: it is still needed to open data it wraps")
    return ring[version]


def new_key() -> bytes:
    return os.urandom(KEY_BYTES)


def wrap(key: bytes, secret: bytes, aad: str) -> bytes:
    nonce = os.urandom(NONCE)
    return nonce + AESGCM(key).encrypt(nonce, secret, aad.encode())


def unwrap(key: bytes, blob: bytes, aad: str) -> bytes:
    try:
        return AESGCM(key).decrypt(bytes(blob[:NONCE]), bytes(blob[NONCE:]), aad.encode())
    except Exception as exc:  # InvalidTag: the wrong key, or the value was changed
        raise CryptoError("A key or value doesn't open: wrong key, or it was tampered with") from exc


def org_key_aad(org_id: UUID, version: int) -> str:
    return f"derham-org-key|{org_id}|{version}"


def object_key_aad(storage_key: str) -> str:
    return f"derham-object-key|{storage_key}"


# ---------- one organisation's keys ----------

@dataclass
class OrgKeys:
    """An organisation's unwrapped data keys (in memory only): seals with the current one, opens with any."""
    org_id: UUID
    keys: dict[int, bytes]
    current: int

    def _aad(self, where: str) -> bytes:
        return f"{self.org_id}|{where}".encode()

    def seal(self, text: str | None, where: str, version: int | None = None) -> str | None:
        if not text:
            return text
        version = self.current if version is None else version
        nonce = os.urandom(NONCE)
        body = AESGCM(self.keys[version]).encrypt(nonce, text.encode(), self._aad(where))
        return PREFIX + base64.urlsafe_b64encode(struct.pack(">I", version) + nonce + body).decode()

    def open(self, value: str | None, where: str) -> str | None:
        if not is_sealed(value):
            return value  # empty, or not sealed yet (before the migration)
        assert value is not None
        raw = base64.urlsafe_b64decode(value[len(PREFIX):])
        version = struct.unpack(">I", raw[:4])[0]
        key = self.keys.get(version)
        if key is None:
            raise CryptoError(f"{where}: sealed with key version {version}, which this organisation no longer has")
        try:
            return AESGCM(key).decrypt(raw[4:4 + NONCE], raw[4 + NONCE:], self._aad(where)).decode()
        except Exception as exc:
            raise CryptoError(f"{where}: doesn't open (wrong key, or changed)") from exc

    def seal_json(self, json_text: str | None, where: str) -> str | None:
        """A JSON column's value (JSON text): stored as a JSON string holding the sealed text."""
        if json_text is None or json_text in ("", "null"):
            return json_text
        return json.dumps(self.seal(json_text, where))

    def open_json(self, stored: Any, where: str) -> Any:
        """A JSON column as read (JSON text, or already parsed): the original JSON text when it was sealed."""
        inner = stored
        if isinstance(stored, str) and stored.startswith('"' + PREFIX):
            inner = json.loads(stored)
        return self.open(inner, where) if is_sealed(inner) else stored

    def seal_bytes(self, data: bytes, aad: str) -> bytes:
        nonce = os.urandom(NONCE)
        return nonce + AESGCM(self.keys[self.current]).encrypt(nonce, data, aad.encode())


def is_sealed(value: Any) -> bool:
    return isinstance(value, str) and value.startswith(PREFIX)


def sealed_version(value: Any) -> int | None:
    """Which organisation key version sealed a value (a JSON column's too); None if it isn't sealed."""
    if isinstance(value, str) and value.startswith('"' + PREFIX):
        value = json.loads(value)
    if not is_sealed(value):
        return None
    return struct.unpack(">I", base64.urlsafe_b64decode(value[len(PREFIX):])[:4])[0]


# ---------- the key store (org_keys, object_keys) ----------

_cache: dict[UUID, tuple[float, OrgKeys]] = {}


def forget(org_id: UUID | None = None) -> None:
    """Drop unwrapped keys from memory (after a rotation, or in tests)."""
    if org_id is None:
        _cache.clear()
    else:
        _cache.pop(org_id, None)


async def org_keys(org_id: UUID) -> OrgKeys:
    """The organisation's keys, created on first use. Read and created on their own connection, committed at once:
    a key must never vanish with a request's rolled-back transaction while something it sealed survives."""
    hit = _cache.get(org_id)
    if hit and time.monotonic() - hit[0] < ORG_KEY_TTL:
        return hit[1]
    from app.core.database import engine
    from app.generated.db.keys import AsyncQuerier

    async with engine.begin() as conn:
        q = AsyncQuerier(conn)
        rows = [r async for r in q.list_org_keys(org_id=org_id)]
        if not rows:
            kek_version, kek = current_master()
            await q.insert_org_key(org_id=org_id, version=1, kek_version=kek_version,
                                   wrapped=memoryview(wrap(kek, new_key(), org_key_aad(org_id, 1))))
            rows = [r async for r in q.list_org_keys(org_id=org_id)]
    keys = {r.version: unwrap(master(r.kek_version), bytes(r.wrapped), org_key_aad(org_id, r.version)) for r in rows}
    live = [r.version for r in rows if r.retired_at is None] or [max(keys)]
    found = OrgKeys(org_id, keys, max(live))
    _cache[org_id] = (time.monotonic(), found)
    return found


def org_of(storage_key: str) -> UUID | None:
    """The organisation a stored file belongs to: its key starts with the organisation's id."""
    try:
        return UUID(storage_key.split("/", 1)[0])
    except ValueError:
        return None


async def seal_object(storage_key: str, data: bytes) -> bytes:
    """A file as stored: its own random key (wrapped by the organisation's key, kept in object_keys) seals it.
    Files outside an organisation (avatars) are stored as they are."""
    org_id = org_of(storage_key)
    if org_id is None:
        return data
    keys = await org_keys(org_id)
    file_key = new_key()
    from app.core.database import engine
    from app.generated.db.keys import AsyncQuerier

    async with engine.begin() as conn:
        await AsyncQuerier(conn).put_object_key(
            storage_key=storage_key, org_id=org_id, key_version=keys.current,
            wrapped=memoryview(wrap(keys.keys[keys.current], file_key, object_key_aad(storage_key))))
    nonce = os.urandom(NONCE)
    return OBJECT_MAGIC + nonce + AESGCM(file_key).encrypt(nonce, data, storage_key.encode())


async def open_object(storage_key: str, blob: bytes) -> bytes:
    if not blob.startswith(OBJECT_MAGIC):
        return blob  # stored before encryption (or not an organisation's file)
    from app.core.database import engine
    from app.generated.db.keys import AsyncQuerier

    async with engine.connect() as conn:
        row = await AsyncQuerier(conn).get_object_key(storage_key=storage_key)
    if row is None:
        raise CryptoError(f"No key for {storage_key}")
    keys = await org_keys(row.org_id)
    if row.key_version not in keys.keys:
        forget(row.org_id)  # rotated by another process meanwhile
        keys = await org_keys(row.org_id)
    file_key = unwrap(keys.keys[row.key_version], bytes(row.wrapped), object_key_aad(storage_key))
    body = blob[len(OBJECT_MAGIC):]
    try:
        return AESGCM(file_key).decrypt(body[:NONCE], body[NONCE:], storage_key.encode())
    except Exception as exc:
        raise CryptoError(f"{storage_key} doesn't open (wrong key, or changed)") from exc


async def forget_object(storage_key: str) -> None:
    from app.core.database import engine
    from app.generated.db.keys import AsyncQuerier

    async with engine.begin() as conn:
        await AsyncQuerier(conn).delete_object_key(storage_key=storage_key)


# ---------- the shared cache (Redis): sealed with a key derived from the master key ----------

def _cache_key(version: str) -> bytes:
    return HKDF(algorithm=hashes.SHA256(), length=KEY_BYTES, salt=None,
                info=b"derham-redis-cache").derive(master(version))


def seal_cache(text: str) -> str:
    """Redis values (AI answers, job state): unreadable without the master key. A new master key simply turns old
    entries into misses (they expire anyway)."""
    version, _ = current_master()
    nonce = os.urandom(NONCE)
    body = AESGCM(_cache_key(version)).encrypt(nonce, text.encode(), b"derham-cache")
    return f"{CACHE_PREFIX}{version}:" + base64.urlsafe_b64encode(nonce + body).decode()


def open_cache(value: str | None) -> str | None:
    """None when it doesn't open (an old master key, or a value from before): the caller treats it as a miss."""
    if not value or not value.startswith(CACHE_PREFIX):
        return None
    version, _, encoded = value[len(CACHE_PREFIX):].partition(":")
    try:
        raw = base64.urlsafe_b64decode(encoded)
        return AESGCM(_cache_key(version)).decrypt(raw[:NONCE], raw[NONCE:], b"derham-cache").decode()
    except Exception:  # noqa: BLE001 — unknown version or changed: a miss
        return None


def fingerprint(text: str) -> str:
    """A keyed fingerprint (not a plain hash: an attacker can't test guesses without the master key)."""
    import hmac

    _, key = current_master()
    return hmac.new(key, text.encode(), hashlib.sha256).hexdigest()
