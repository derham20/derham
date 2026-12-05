"""The key facts of a document (employer, salary, rent, term…) and the knowledge base that says what to look for.

What to look for in each kind of document lives in the database (key_field_definitions). It starts from a built-in
list (doctypes.KEY_FIELDS); the first time a type is analysed, the AI researches what a reviewer must find in that
kind of document under Algerian law, once; and a fact the AI finds in a document that isn't listed yet is added for
that type, so the next documents benefit. Each fact read from a document carries the document's own words and where
they are in its text, so the contract page can highlight it in place.
"""

import logging
import re
from typing import Any

from pydantic import BaseModel

from app.core.config import settings
from app.core.database import engine
from app.core.llm import LLMError, chat_json
from app.generated.db import key_fields as q
from app.modules.contracts.compliance import KeyField, clause_hash
from app.modules.contracts.doctypes import KEY_FIELDS, LABELS
from app.core.untrusted import DATA_RULE

log = logging.getLogger(__name__)

SLUG = re.compile(r"^[a-z][a-z0-9_]{1,40}$")
MAX_FOUND_PER_DOCUMENT = 6  # new kinds of fact one document may add to the knowledge base


class FieldDef(BaseModel):
    key: str
    label: str
    description: str = ""


class Research(BaseModel):
    fields: list[FieldDef] = []


class Fact(BaseModel):
    key: str
    label: str = ""
    value: str = ""
    excerpt: str = ""
    line: int = 0


class Facts(BaseModel):
    facts: list[Fact] = []


RESEARCH_PROMPT = """You are an expert in Algerian law and contract review. For the kind of document given, list the \
key facts a reviewer must find in it before checking it against the law: who the parties are, what is exchanged, \
amounts, dates, durations, conditions that matter legally. Return JSON:
{"fields": [{"key": str, "label": str, "description": str}]}
Only fields that aren't already listed (given below): never the same thing under another name (e.g. no \
"remuneration" when "salary" is listed). Up to 10 fields, most important first. "key": short snake_case English. \
"label": 1-3 words. "description": what to look for, one sentence."""

FACTS_PROMPT = """You read legal documents governed by Algerian law (French, Arabic or English), given with numbered \
lines ("L12: ..."). Find the document's key facts. Return JSON:
{"facts": [{"key": str, "label": str, "value": str, "excerpt": str, "line": int}]}
Look for the fields listed (by key). You may add other facts that matter for this document, with a new snake_case key \
and a label. "value": short, in English (e.g. "120,000 DZD per month"). "excerpt": the document's exact words the fact \
is read from, copied character for character (no line numbers). "line": the number of the line the excerpt starts on. \
Leave out a field the document doesn't state; never guess.""" + "\n" + DATA_RULE


async def _add(querier: q.AsyncQuerier, **field: Any) -> None:
    await querier.add_key_field(q.AddKeyFieldParams(**field))


async def fields_for(document_type: str) -> list[FieldDef]:
    """What to look for in this kind of document: the knowledge base, seeded and researched on first use."""
    async with engine.begin() as conn:
        querier = q.AsyncQuerier(conn)
        known = [r async for r in querier.list_key_fields(document_type=document_type)]
        if not known:
            for position, (key, label) in enumerate(KEY_FIELDS.get(document_type, KEY_FIELDS["other"])):
                await _add(querier, document_type=document_type, key=key, label=label, description="",
                                            source="built_in", position=position)
            known = [r async for r in querier.list_key_fields(document_type=document_type)]
        researched = await querier.get_research(document_type=document_type) is not None
    if not researched:
        await research(document_type, [FieldDef(key=r.key, label=r.label) for r in known])
        async with engine.connect() as conn:
            known = [r async for r in q.AsyncQuerier(conn).list_key_fields(document_type=document_type)]
    return [FieldDef(key=r.key, label=r.label, description=r.description) for r in known]


async def research(document_type: str, listed: list[FieldDef]) -> None:
    """Asks the AI, once per type, what else a reviewer must find in this kind of document; keeps what it says."""
    try:
        found = await chat_json(
            [{"role": "system", "content": RESEARCH_PROMPT},
             {"role": "user", "content": f"Kind of document: {LABELS.get(document_type, document_type)} "
                                         f"({document_type}), governed by Algerian law.\nAlready listed: "
                                         + ", ".join(f"{f.key} ({f.label})" for f in listed)}],
            Research,
        )
    except LLMError as exc:
        log.warning("key facts: research for %s failed: %s", document_type, exc)
        return  # tried again next time
    async with engine.begin() as conn:
        querier = q.AsyncQuerier(conn)
        for position, f in enumerate(found.fields[:20]):
            if SLUG.match(f.key) and f.label.strip():
                await _add(querier, document_type=document_type, key=f.key, label=f.label.strip()[:60],
                                            description=f.description.strip()[:300], source="research",
                                            position=100 + position)
        await querier.mark_researched(document_type=document_type, model=settings.llm_model)


def locate(content: str, excerpt: str, line: int) -> tuple[int, int] | None:
    """Where the excerpt is in the text (start, end offsets): from the line the AI pointed at, else anywhere; spaces
    may differ (a PDF's text is often spaced differently from what the AI copied)."""
    excerpt = excerpt.strip()
    if not excerpt:
        return None
    lines = content.splitlines(keepends=True)
    near = sum(len(x) for x in lines[: max(line - 1, 0)]) if 0 < line <= len(lines) else 0
    for start_at in (near, 0):
        found = content.find(excerpt, start_at)
        if found >= 0:
            return found, found + len(excerpt)
    flexible = re.compile(r"\s+".join(re.escape(part) for part in excerpt.split()))
    match = flexible.search(content, near) or flexible.search(content)
    return (match.start(), match.end()) if match else None


def _clause_of(text: str, clauses: list[dict[str, Any]]) -> str:
    return next((c["clause_id"] for c in clauses if text and text[:60] in c.get("text", "")), "")


def carried_over(content: str, previous: list[KeyField], clauses: list[dict[str, Any]],
                 edited: set[str]) -> list[KeyField]:
    """The facts of the last reading still in the text, outside the edited clauses: kept as they were (only their
    place is updated), so an edit elsewhere never changes them."""
    kept = []
    for fact in previous:
        where = locate(content, fact.excerpt, 0)
        if not where:
            continue
        clause_id = _clause_of(content[where[0]:where[1]], clauses)
        if clause_id in edited:
            continue  # its clause was edited: read it again
        kept.append(fact.model_copy(update={"start": where[0], "end": where[1], "clause_id": clause_id}))
    return kept


async def read(content: str, numbered: str, document_type: str, clauses: list[dict[str, Any]],
               previous: list[KeyField] | None = None, known_clauses: set[str] | None = None) -> list[KeyField]:
    """The document's key facts, each with where it is. New kinds of fact go into the knowledge base.

    After an edit (`previous`: the last reading's facts; `known_clauses`: the fingerprints of the clauses as last
    checked), facts outside the edited clauses are kept as they were, and only the edited clauses are read again."""
    fields = await fields_for(document_type)
    kept: list[KeyField] = []
    scope = "Document:\n" + numbered
    if previous is not None and known_clauses:
        edited = {c["clause_id"] for c in clauses if clause_hash(c) not in known_clauses}
        kept = carried_over(content, previous, clauses, edited)
        if not edited:
            return kept
        scope = "Only these parts of the document changed: find the facts in them.\n\n" + "\n\n".join(
            f"[{c.get('heading') or c['clause_id']}]\n{c.get('text', '')}" for c in clauses if c["clause_id"] in edited)
    try:
        result = await chat_json(
            [{"role": "system", "content": FACTS_PROMPT},
             {"role": "user", "content": "Kind of document: " + LABELS.get(document_type, document_type)
                                         + "\nFields to look for:\n"
                                         + "\n".join(f"- {f.key}: {f.label}" + (f" ({f.description})" if f.description else "")
                                                     for f in fields)
                                         + "\n\n" + scope}],
            Facts,
            cached=True, light=True,  # mechanical; a re-run of the same text gives the same facts, from Redis
            **({"model": settings.llm_fast_model} if settings.llm_fast_model else {}),
        )
    except LLMError as exc:
        log.warning("key facts: reading failed: %s", exc)
        return kept

    by_key = {f.key: f for f in fields}
    order = {f.key: i for i, f in enumerate(fields)}
    facts: list[KeyField] = list(kept)
    new: list[Fact] = []
    for fact in result.facts:
        key = fact.key.strip().lower()
        if not fact.value.strip() or not SLUG.match(key) or any(f.key == key for f in facts):
            continue
        where = locate(content, fact.excerpt, fact.line)
        if where and any(f.start is not None and f.end is not None and where[0] < f.end and f.start < where[1]
                         for f in facts):
            continue  # the same words as a fact already kept: the same fact under another name
        if key not in by_key:
            if not fact.label.strip() or len(new) >= MAX_FOUND_PER_DOCUMENT:
                continue
            new.append(fact)
        found_text = content[where[0]:where[1]] if where else ""  # the document's own words, as spaced in it
        clause_id = _clause_of(found_text, clauses)
        facts.append(KeyField(
            key=key, label=by_key[key].label if key in by_key else fact.label.strip()[:60], value=fact.value.strip(),
            excerpt=found_text or fact.excerpt.strip(), clause_id=clause_id,
            start=where[0] if where else None, end=where[1] if where else None, found=key not in by_key,
        ))
    if new:
        async with engine.begin() as conn:
            querier = q.AsyncQuerier(conn)
            for fact in new:
                await _add(querier, document_type=document_type, key=fact.key.strip().lower(),
                                            label=fact.label.strip()[:60], description="", source="found",
                                            position=500)
    facts.sort(key=lambda f: order.get(f.key, len(order)))
    return facts
