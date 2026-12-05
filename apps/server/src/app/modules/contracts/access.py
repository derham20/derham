"""FR-ACC-01: who may open which contract. Owners: every contract of their organisation. Anyone else: the contracts
they uploaded and the ones an owner assigned to them. Out of reach looks the same as missing (404), so a contract's
name never leaks to someone who can't open it."""

from uuid import UUID

from app.api.dependencies import OrgUser


def viewer_of(user: OrgUser) -> UUID | None:
    """The viewer_id the access-checked queries take: None for an owner (no restriction), else the user's id."""
    return None if user.role == "owner" else user.id
