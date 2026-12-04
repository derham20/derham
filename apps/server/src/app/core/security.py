import secrets

from pwdlib import PasswordHash

_hasher = PasswordHash.recommended()  # argon2id

# Verifying against this keeps login timing the same whether or not the email exists.
DUMMY_HASH = _hasher.hash("timing-equaliser")


def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(password: str, password_hash: str) -> bool:
    return _hasher.verify(password, password_hash)


def new_token() -> str:
    return secrets.token_urlsafe(32)
