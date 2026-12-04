"""After an edit, the compliance check and the key facts only look again at what changed."""

import asyncio
import json

from app.modules.contracts import compliance
from app.modules.contracts.compliance import KeyField, Profile
from app.modules.contracts.key_facts import carried_over

CLAUSES = [
    {"clause_id": "c1", "heading": "Paiement", "text": "Le client paie sous 60 jours."},
    {"clause_id": "c2", "heading": "Livraison", "text": "Livraison sous 10 jours."},
    {"clause_id": "c3", "heading": "Droit", "text": "Droit algérien."},
]


def run(clauses, previous=None, profile=Profile(), document_type="Sale / supply contract"):
    """One check with the AI faked; returns the outcome and which clauses the AI was asked about."""
    asked: list[str] = []

    async def fake(messages, schema, **kwargs):
        payload = json.loads(messages[-1]["content"])
        if schema is compliance.Routing:
            ids = [r["rule_id"] for r in payload["rules"]]
            asked.extend(c["clause_id"] for c in payload["clauses"])
            return schema.model_validate({"clauses": [{"clause_id": c["clause_id"], "rule_ids": ids}
                                                      for c in payload["clauses"]], "document_rule_ids": []})
        if schema is compliance.Verdicts:
            text = payload.get("clause", {}).get("text", "")
            return schema.model_validate({"verdicts": [
                {"rule_id": r["rule_id"], "status": "non_compliant" if "60" in text else "compliant",
                 "reason": f"read: {text}"} for r in payload["rules"]]})
        return schema.model_validate({"executive_summary": "s", "recommendation": "r"})

    original = compliance.chat_json
    compliance.chat_json = fake
    try:
        outcome = asyncio.run(compliance.check(document_type, profile, clauses, [], previous=previous))
    finally:
        compliance.chat_json = original
    return outcome, asked


def test_an_unchanged_document_checks_no_clause_again():
    first, asked = run(CLAUSES)
    assert sorted(asked) == ["c1", "c2", "c3"] and first.rechecked == 3
    again, asked = run(CLAUSES, previous=first.cache)
    assert asked == [] and (again.rechecked, again.reused) == (0, 3)
    assert again.clause_checks == first.clause_checks and again.score == first.score


def test_only_the_edited_clause_is_checked_again():
    first, _ = run(CLAUSES)
    edited = [CLAUSES[0] | {"text": "Le client paie sous 30 jours."}, *CLAUSES[1:]]
    second, asked = run(edited, previous=first.cache)
    assert asked == ["c1"] and (second.rechecked, second.reused) == (1, 2)
    assert second.clause_checks["c1"][0]["status"] == "compliant"  # the edit fixed it
    assert second.clause_checks["c2"] == first.clause_checks["c2"]  # the others, exactly as before
    # A clause renumbered by a new split keeps its verdicts: they follow its text, not its id.
    moved = [{"clause_id": "c9", "heading": "Intro", "text": "Préambule."}] + [
        c | {"clause_id": f"c{i + 10}"} for i, c in enumerate(edited)]
    third, asked = run(moved, previous=second.cache)
    assert asked == ["c9"] and third.reused == 3


def test_a_new_context_checks_everything_again():
    first, _ = run(CLAUSES)
    abroad = Profile(international=True, currencies=["EUR"])
    second, asked = run(CLAUSES, previous=first.cache, profile=abroad)
    assert sorted(asked) == ["c1", "c2", "c3"]  # every verdict depends on the context
    third, asked = run(CLAUSES, previous=first.cache, document_type="Service agreement")
    assert sorted(asked) == ["c1", "c2", "c3"]


def test_key_facts_outside_the_edited_clauses_are_kept():
    old_text = "Le salaire est de 120 000 DZD.\nLe poste est développeur.\n"
    new_text = "Préambule ajouté.\n" + old_text.replace("développeur", "analyste")
    salary = KeyField(key="salary", label="Salary", value="120,000 DZD", excerpt="120 000 DZD", start=18, end=29)
    position = KeyField(key="position", label="Position", value="Developer", excerpt="développeur")
    clauses = [{"clause_id": "c1", "text": "Le salaire est de 120 000 DZD."},
               {"clause_id": "c2", "text": "Le poste est analyste."}]
    kept = carried_over(new_text, [salary, position], clauses, edited={"c2"})
    assert [(f.key, f.value, f.clause_id) for f in kept] == [("salary", "120,000 DZD", "c1")]  # as it was
    assert new_text[kept[0].start:kept[0].end] == "120 000 DZD"  # moved with the text
