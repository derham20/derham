"""The clause-by-clause compliance check: which rules can apply, how the score is computed, and a person's choice of
document type."""

from types import SimpleNamespace

from app.modules.contracts import compliance
from app.modules.contracts.compliance import Profile, Rule, Verdict, can_apply, rules_from, score_of
from helpers import create_contract, signup


def rule(severity="major", **scope) -> Rule:
    return Rule(id="r1", key="k", policy_name="P", policy_type="Civil law", title="T", text="", check_hint="",
                conditions="", severity=severity, sanction="obligation", applies_to=scope or None)


EMPLOYMENT = Profile(legal_types=["travail"], parties=[
    {"name": "Acme", "kinds": ["employeur"], "country": "Algeria"},
    {"name": "Karim", "kinds": ["salarie"], "country": "Algeria"},
])


def test_a_rule_applies_by_its_own_scope():
    assert can_apply(rule(contract_types=["travail"], parties=["employeur", "salarie"]), EMPLOYMENT)
    assert can_apply(rule(contract_types=["any"]), EMPLOYMENT)
    assert not can_apply(rule(contract_types=["assurance"]), EMPLOYMENT)  # insurance law: not this contract
    assert not can_apply(rule(contract_types=["any"], parties=["mineur"]), EMPLOYMENT)  # no minor is a party
    assert not can_apply(rule(contract_types=["any"], features=["arbitration_clause"]), EMPLOYMENT)
    assert can_apply(rule(), EMPLOYMENT)  # an organisation's own rule: no scope, it applies
    assert can_apply(rule(contract_types=["assurance"]), Profile())  # nothing known about the document: keep it


def test_a_foreign_party_makes_it_international_for_the_rules():
    abroad = Profile(legal_types=["prestation_services"], parties=[
        {"name": "Tyrhal", "kinds": ["commercant"], "country": "Oman", "foreign": True},
        {"name": "Ramzi", "kinds": ["particulier"], "country": "Algeria"}])
    assert "etranger" in abroad.party_kinds()
    assert can_apply(rule(contract_types=["any"], parties=["etranger"]), abroad)
    assert not can_apply(rule(contract_types=["any"], parties=["etranger"]), EMPLOYMENT)


def test_the_currency_rule_is_always_checked_and_depends_on_the_parties():
    [currency] = [r for r in rules_from([]) if r.key == "builtin.currency.dzd_between_residents"]
    assert "may state amounts in a foreign currency such as EUR or USD" in currency.text
    assert currency.citations[0]["citation"] == "Monetary and Banking Law (Law 23-09), art. 4"
    seed = SimpleNamespace(name="Labour", policy_type="Employment", org_id=None, clauses=[{
        "clause_id": "employment.x", "title": "Wages", "text": "…", "mandatory": True,
        "rule": {"severity": "blocking", "sanction": "clause_nulle", "check_hint": "h",
                 "applies_to": {"contract_types": ["travail"], "parties": [], "features": [], "conditions": ""},
                 "basis": [{"citation": "Law 90-11, art. 80", "source_url": "https://x"}]}}])
    labour, _ = rules_from([seed])
    assert (labour.severity, labour.citations) == ("blocking", [{"citation": "Law 90-11, art. 80", "source_url": "https://x"}])


def test_the_score_weighs_rules_by_severity():
    def v(status):
        return Verdict(rule_id="r1", status=status)

    assert score_of([]) == 100.0  # nothing applicable: nothing wrong
    assert score_of([(rule("blocking"), v("compliant")), (rule("minor"), v("non_compliant"))]) == round(500 / 6, 1)
    assert score_of([(rule("major"), v("partial"))]) == 50.0
    assert score_of([(rule("major"), v("not_applicable")), (rule("info"), v("non_compliant"))]) == 100.0
    # Models' own words: a violation is never lost as "not applicable"; an unreadable word stays a problem to look at.
    assert Verdict(rule_id="r1", status="violated").status == "non_compliant"
    assert Verdict(rule_id="r1", status="Complies").status == "compliant"
    assert Verdict(rule_id="r1", status="N/A").status == "not_applicable"
    assert Verdict(rule_id="r1", status="nonsense").status == "partial"
    assert Verdict(rule_id="r1", status="compliant", confidence=80).confidence == 0.8


def test_a_person_can_set_the_document_type_and_it_is_kept(client, monkeypatch):
    from app.modules.contracts import service

    started = []

    async def fake_job(self, user, contract_id, kind, policy_ids=None, chain_compliance=False):
        started.append((kind, chain_compliance))
        return "job"

    monkeypatch.setattr(service.ContractService, "start_job", fake_job)
    signup(client)
    c = create_contract(client)
    res = client.put(f"/contract/{c['_id']}/document-type", json={"document_type": "lease"})
    assert res.status_code == 200, res.text
    assert res.json()["document_type"] == "lease" and res.json()["document_type_locked"] is True
    assert started == [("extract_clauses", True)]  # analysed again, with the rules of a lease
    assert client.put(f"/contract/{c['_id']}/document-type", json={"document_type": "spaceship"}).status_code == 422
    assert compliance  # the module under test


def test_routing_and_verdicts_accept_how_models_actually_write_them():
    from app.modules.contracts.compliance import Routing, Verdicts

    routed = Routing.model_validate({"clauses": {"c3": ["r1", 2], "c4": "r5, r6"}, "document_rule_ids": None})
    assert [(c.clause_id, c.rule_ids) for c in routed.clauses] == [("c3", ["r1", "r2"]), ("c4", ["r5", "r6"])]
    assert routed.document_rule_ids == []
    verdicts = Verdicts.model_validate({"verdicts": {"r1": {"status": "violated", "reason": "x"}, "r2": "complies"}})
    assert [(v.rule_id, v.status) for v in verdicts.verdicts] == [("r1", "non_compliant"), ("r2", "compliant")]
    assert Verdicts.model_validate({"verdicts": None}).verdicts == []
