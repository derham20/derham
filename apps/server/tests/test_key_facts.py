"""The key-fact knowledge base: seeded, researched once per document type, and grown by what documents show."""

import pytest

from app.modules.contracts import key_facts
from app.modules.contracts.key_facts import locate


def test_an_excerpt_is_found_where_the_ai_pointed_even_spaced_differently():
    text = "L'employé perçoit 120 000 DZD.\nArticle 2 : le salaire de base\nest de 120 000 DZD par mois."
    assert locate(text, "120 000 DZD", 3) == (text.rindex("120 000 DZD"), text.rindex("120 000 DZD") + 11)  # line 3's
    start, end = locate(text, "le  salaire de base est", 2)  # spaces and a line break differ from the copy
    assert text[start:end] == "le salaire de base\nest"
    assert locate(text, "absent", 1) is None and locate(text, "", 1) is None


@pytest.fixture
def research_calls(monkeypatch):
    """A clean database, and the AI's research recorded instead of asked."""
    calls: list[str] = []

    async def fake_chat_json(messages, schema, **kwargs):
        calls.append(messages[-1]["content"])
        return schema.model_validate({"fields": [
            {"key": "rent_review", "label": "Rent review", "description": "How and when the rent changes."},
            {"key": "rent", "label": "Duplicate of a built-in"}]})

    monkeypatch.setattr(key_facts, "chat_json", fake_chat_json)
    return calls


def test_a_type_is_researched_once_and_kept(client, research_calls):
    run = client.portal.call  # the app's own event loop (its database pool lives there)
    first = run(key_facts.fields_for, "lease")
    keys = [f.key for f in first]
    assert keys[:3] == ["lessor", "lessee", "property"]  # the built-in list, in order
    assert "rent_review" in keys and keys.count("rent") == 1  # research added, without duplicating
    assert next(f for f in first if f.key == "rent_review").description == "How and when the rent changes."
    run(key_facts.fields_for, "lease")
    assert len(research_calls) == 1  # once per type
    assert "Already listed: lessor (Lessor)" in research_calls[0]  # so it adds, without renaming what's there
