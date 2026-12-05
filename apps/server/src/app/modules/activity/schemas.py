from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel


class Person(BaseModel):
    id: str
    full_name: str
    email: str


class ContractChangeOut(BaseModel):
    """One saved change to a contract's text, for the home feed: like a commit."""

    id: int
    kind: Literal["edited", "saved"]  # edited live (FR-COL-02), or saved from the form
    contract_id: str
    contract_name: str
    version: int
    lines_added: int
    lines_removed: int
    sections: list[str]  # the sections it touched (live edits only)
    author: Person | None  # None once the account is deleted
    co_authors: list[Person]  # who edited the same sections with the author
    created_at: datetime


class DayCount(BaseModel):
    date: str  # YYYY-MM-DD, in the viewer's time zone
    count: int


class ContributionsOut(BaseModel):
    """How much was done each day: the viewer's own actions, or (owners) everyone's in the organisation."""

    scope: Literal["mine", "team"]
    days: list[DayCount]  # only days with activity
    total: int


class ActivityItemOut(BaseModel):
    """One thing someone did: created, edited, submitted for review, approved, signed, commented…"""

    id: int
    action_type: str
    actor: Person
    target_type: str
    target_id: str
    contract_name: str | None  # when it concerns a contract
    metadata: dict[str, Any]
    created_at: datetime


class ContractChangesPage(BaseModel):
    items: list[ContractChangeOut]
    next_before: int | None  # pass as ?before= for the next (older) page; None at the end
