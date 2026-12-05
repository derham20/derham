"""The compliance check, clause by clause (FR-AI-03).

1. Context: the document's profile, read during extraction (parties, international or not, governing law,
   currencies, features…).
2. Candidate rules: from the policies, those whose own `applies_to` fits this document (contract types, kinds of
   party, features), plus the built-in rules (BUILT_IN). Decided by code, not by the model.
3. Routing (one call): which candidate rules concern each clause, given its content and the whole document, and
   which concern the document as a whole (what it must contain).
4. Each clause against its rules, in context (one call per clause, a few at a time), and the document against its
   rules (one call): a verdict per rule (compliant, partial, non-compliant, missing, not applicable), why, the words
   concerned and the fix.
5. The score, computed here from the verdicts: applicable rules weighted by severity, partial counting half.
6. A short summary and recommendation from the findings (one call).

Only rules and clauses the check was given can be cited; every finding carries its rule's legal basis.
"""

import asyncio
import hashlib
import json
import logging
import re
from dataclasses import dataclass, field
from typing import Annotated, Any, Literal

from pydantic import BaseModel, BeforeValidator, Field

from app.core.config import settings
from app.core.llm import LLMError, OverthoughtError, chat_json
from app.core.untrusted import DATA_RULE, clean
from app.modules.contracts.doctypes import Feature, LegalType, PartyKind

log = logging.getLogger(__name__)

CONCURRENCY = 8  # calls at once
ROUTING_BATCH = 6  # clauses per routing call: small calls answer fast, and in parallel
SEVERITY_WEIGHT = {"blocking": 5, "major": 3, "minor": 1, "info": 0}
FINDING_SEVERITY = {"blocking": "critical", "major": "high", "minor": "medium", "info": "low"}
IMPACT = {
    "nullite_absolue": "severe", "sanction_penale": "severe", "nullite_relative": "significant",
    "clause_nulle": "significant", "requalification": "significant", "sanction_administrative": "significant",
    "obligation": "moderate", "inopposabilite": "moderate", "preuve_impossible": "moderate", "information": "minimal",
}
DOMAIN = {
    "Data protection": "data_privacy", "Dispute resolution": "dispute_resolution", "Banking": "financial",
    "Built-in": "payment_terms",
}


def _known(choices: Any) -> Any:
    allowed = set(choices.__args__)
    return BeforeValidator(lambda v: [x for x in v if x in allowed] if isinstance(v, list) else [])


# ---------- 1. the document's profile (returned by the extraction call) ----------

class Party(BaseModel):
    name: str = ""
    role: str = ""  # as the contract calls it: employer, buyer, lessor…
    kinds: Annotated[list[PartyKind], _known(PartyKind)] = []
    country: str = ""  # where it is established or resident
    foreign: bool = False  # not resident in Algeria


class KeyField(BaseModel):
    key: str  # one of its document type's KEY_FIELDS
    label: str = ""
    value: str = ""
    excerpt: str = ""  # the document's own words it was read from
    clause_id: str = ""  # the clause holding the excerpt
    start: int | None = None  # where the excerpt is in the document's text (character offsets), to highlight it
    end: int | None = None
    found: bool = False  # not in the knowledge base before this document (the AI found it)


class Profile(BaseModel):
    legal_types: Annotated[list[LegalType], _known(LegalType)] = []
    parties: list[Party] = []
    international: bool = False  # a party abroad, or performed abroad
    governing_law: str = ""
    jurisdiction: str = ""
    currencies: list[str] = []
    place_of_performance: str = ""
    features: Annotated[list[Feature], _known(Feature)] = []
    summary: str = ""  # what the document does, in one sentence
    key_fields: list[KeyField] = []  # the facts that matter for its type (salary, rent, term…), where they are

    def party_kinds(self) -> set[str]:
        kinds = {k for p in self.parties for k in p.kinds}
        return kinds | ({"etranger"} if any(p.foreign for p in self.parties) else set())


PROFILE_PROMPT_PART = """
- "profile": the document as a whole, the context its clauses are checked in:
  {"legal_types": [str], "parties": [{"name": str, "role": str, "kinds": [str], "country": str, "foreign": bool}],
   "international": bool, "governing_law": str, "jurisdiction": str, "currencies": [str],
   "place_of_performance": str, "features": [str], "summary": str}
  legal_types are the legal kinds of contract it is, from: """ + ", ".join(LegalType.__args__) + """.
  Party kinds, from: """ + ", ".join(PartyKind.__args__) + """. "foreign": not resident in Algeria.
  "international": a party is foreign, or it is performed abroad. Currencies as ISO codes (DZD, EUR, USD…).
  Features it has, from: """ + ", ".join(Feature.__args__) + """. Empty values when the text doesn't say."""


# ---------- 2. rules ----------

@dataclass
class Rule:
    id: str  # unique in a check: r1, r2…
    key: str  # its own id in the policy (e.g. employment.duration.open_ended_default)
    policy_name: str
    policy_type: str
    title: str
    text: str
    check_hint: str
    conditions: str
    severity: str  # blocking, major, minor, info
    sanction: str
    citations: list[dict[str, str]] = field(default_factory=list)
    applies_to: dict[str, Any] | None = None  # None: an organisation's own rule (no structured scope)

    @property
    def ref(self) -> str:
        """Stable from one check to the next (unlike `id`): its policy, its own key and title."""
        return f"{self.policy_name}::{self.key}::{self.title}"


def clause_hash(clause: dict[str, Any]) -> str:
    """A clause's fingerprint: its heading and text, spacing ignored. Unchanged text keeps its verdicts."""
    text = re.sub(r"\s+", " ", f"{clause.get('heading') or ''}\n{clause.get('text') or ''}").strip()
    return hashlib.sha256(text.encode()).hexdigest()[:24]


def context_hash(document_type: str, profile: Profile, rules: list[Rule]) -> str:
    """What every verdict depends on besides its clause: the document's kind and profile, and the rules in play.
    When it changes, nothing earlier is reused."""
    # Only what decides the verdicts, not how the AI happened to word the profile this time (party names, the
    # phrasing of the governing law): a re-read after an edit must not throw every earlier verdict away.
    law = profile.governing_law.lower()
    basis = {"type": document_type, "rules": sorted(r.ref for r in rules),
             "legal_types": sorted(profile.legal_types), "party_kinds": sorted(profile.party_kinds()),
             "international": profile.international, "features": sorted(profile.features),
             "currencies": sorted({c.strip().upper() for c in profile.currencies if c.strip()}),
             "algerian_law": any(w in law for w in ("alg", "الجزائر")) or not law}
    return hashlib.sha256(json.dumps(basis, sort_keys=True, ensure_ascii=False).encode()).hexdigest()[:24]


# Rules the platform checks whatever the library holds (Law 23-09 art. 4: only the Banque d'Algérie's money is legal
# tender; payment in a foreign currency is a matter of exchange regulation, Commercial Code arts. 417 and 507).
BUILT_IN = [{
    "key": "builtin.currency.dzd_between_residents",
    "title": "Amounts between residents are stated and paid in Algerian dinars",
    "text": "The dinar issued by the Banque d'Algérie is the only legal tender in Algeria. Prices, wages and other "
            "amounts owed between parties resident in Algeria, and wages for work performed in Algeria, are stated "
            "and paid in DZD. A contract with a party resident abroad (an international contract) may state amounts "
            "in a foreign currency such as EUR or USD, subject to the exchange regulations of the Banque d'Algérie.",
    "check_hint": "Look at who the parties are and where they are resident, and where the work or delivery takes "
                  "place. Flag a foreign currency only when every party is resident in Algeria, or for wages of work "
                  "performed in Algeria. In an international contract a foreign currency is normal: at most note "
                  "that exchange regulations apply.",
    "conditions": "the contract states an amount of money",
    "severity": "major", "sanction": "obligation",
    "citations": [
        {"citation": "Monetary and Banking Law (Law 23-09), art. 4"},
        {"citation": "Commercial Code (Ord. 75-59), arts. 417, 507 (exchange regulations)"},
    ],
}]


def _rule_dict(raw: Any) -> dict[str, Any]:
    return raw if isinstance(raw, dict) else {}


def rules_from(policies: list[Any]) -> list[Rule]:
    """The rules of these policies, and the built-in ones, numbered for this check."""
    rules: list[Rule] = []

    def add(policy_name: str, policy_type: str, clause: dict[str, Any], structured: bool) -> None:
        meta = _rule_dict(clause.get("rule"))
        applies = _rule_dict(meta.get("applies_to")) if structured else None
        rules.append(Rule(
            id=f"r{len(rules) + 1}", key=str(clause.get("clause_id") or clause.get("key") or ""),
            policy_name=policy_name, policy_type=policy_type, title=str(clause.get("title") or ""),
            text=str(clause.get("text") or ""), check_hint=str(meta.get("check_hint") or clause.get("check_hint") or ""),
            conditions=str((applies or {}).get("conditions") or clause.get("conditions") or ""),
            severity=str(meta.get("severity") or clause.get("severity") or ("major" if clause.get("mandatory") else "minor")),
            sanction=str(meta.get("sanction") or clause.get("sanction") or "obligation"),
            citations=[{"citation": str(b.get("citation") or ""), **({"source_url": str(b["source_url"])} if b.get("source_url") else {})}
                       for b in meta.get("basis") or [] if isinstance(b, dict)] or list(clause.get("citations") or []),
            applies_to=applies,
        ))

    for policy in policies:
        clauses = policy.clauses if isinstance(policy.clauses, list) else json.loads(policy.clauses or "[]")
        structured = policy.org_id is None  # the seed library carries applies_to; an org's own policy may not
        for clause in clauses:
            if isinstance(clause, dict):
                add(policy.name, policy.policy_type, clause, structured and bool(_rule_dict(clause.get("rule")).get("applies_to")))
    for clause in BUILT_IN:
        add("Derham built-in checks", "Built-in", clause, False)
    return rules


def can_apply(rule: Rule, profile: Profile) -> bool:
    """Whether a rule can concern this document, from its own scope: contract types, kinds of party, features. What
    its free-text conditions require is left to the check itself."""
    scope = rule.applies_to
    if not scope:
        return True
    types = set(scope.get("contract_types") or [])
    if types and "any" not in types and profile.legal_types and not types & set(profile.legal_types):
        return False
    parties = set(scope.get("parties") or [])
    kinds = profile.party_kinds()
    if parties and kinds and not parties & kinds:
        return False
    features = set(scope.get("features") or [])
    return not (features and not features & set(profile.features))


# ---------- 3-6. the model's answers ----------

def _ids(value: Any) -> list[str]:
    """Rule ids as a model may write them: a list (of strings or numbers), one string ("r1, r2"), or null."""
    if value is None:
        return []
    if isinstance(value, str):
        return [p.strip() for p in re.split(r"[,\s]+", value) if p.strip()]
    if isinstance(value, (int, float)):
        value = [value]
    return [f"r{v}" if isinstance(v, (int, float)) else str(v).strip() for v in value if v is not None]


def _clause_list(value: Any) -> Any:
    """Clauses as a list of {clause_id, rule_ids}, also when a model writes them as {"c3": ["r1", …]}."""
    if value is None:
        return []
    if isinstance(value, dict):
        return [{"clause_id": k, "rule_ids": v} for k, v in value.items()]
    return value


class ClauseRules(BaseModel):
    clause_id: Annotated[str, BeforeValidator(str)]
    rule_ids: Annotated[list[str], BeforeValidator(_ids)] = []


class Routing(BaseModel):
    clauses: Annotated[list[ClauseRules], BeforeValidator(_clause_list)] = []
    # rules about what the whole document must contain or do
    document_rule_ids: Annotated[list[str], BeforeValidator(_ids)] = []


Status = Literal["compliant", "partial", "non_compliant", "missing", "not_applicable"]
_STATUS_WORDS = {  # what models write instead
    "violated": "non_compliant", "violation": "non_compliant", "fail": "non_compliant", "fails": "non_compliant",
    "failed": "non_compliant", "noncompliant": "non_compliant", "non-compliant": "non_compliant",
    "breach": "non_compliant", "breached": "non_compliant", "pass": "compliant", "passes": "compliant",
    "complies": "compliant", "ok": "compliant", "satisfied": "compliant", "partially_compliant": "partial",
    "partially": "partial", "partly": "partial", "absent": "missing", "not_found": "missing",
    "n/a": "not_applicable", "na": "not_applicable", "not applicable": "not_applicable", "irrelevant": "not_applicable",
}


def _status(value: Any) -> str:
    """A model's word for the verdict as one of ours. One we can't read is kept as a problem to look at (partial),
    never dropped as "not applicable": that would hide a violation."""
    word = str(value or "").strip().lower().replace(" ", "_") if value else ""
    if word in Status.__args__:
        return word
    return _STATUS_WORDS.get(word, _STATUS_WORDS.get(word.replace("_", " "), "partial"))


class Verdict(BaseModel):
    rule_id: Annotated[str, BeforeValidator(lambda v: f"r{v}" if isinstance(v, (int, float)) else str(v))]
    status: Annotated[Status, BeforeValidator(_status)]
    reason: str = ""
    excerpt: str = ""  # the clause's own words concerned
    fix: str = ""
    clause_ids: list[str] = []  # for a document-level rule: the clauses concerned
    confidence: Annotated[float, BeforeValidator(lambda v: v / 100 if isinstance(v, (int, float)) and v > 1 else v),
                          Field(ge=0, le=1)] = 0.7


def _verdict_list(value: Any) -> Any:
    """Verdicts as a list, also when a model writes them keyed by rule id ({"r1": {...}}) or as null."""
    if value is None:
        return []
    if isinstance(value, dict):
        return [{"rule_id": k, **(v if isinstance(v, dict) else {"status": v})} for k, v in value.items()]
    return value


class Verdicts(BaseModel):
    verdicts: Annotated[list[Verdict], BeforeValidator(_verdict_list)] = []


class Summary(BaseModel):
    executive_summary: str = ""
    recommendation: str = ""
    required_actions: list[str] = []


CONTEXT_PROMPT = """You check contracts governed by Algerian law (written in French, Arabic or English) against legal and \
policy rules. You are given the document's context (its type and profile: parties, whether it is international, \
governing law, currencies…). Judge everything in that context: a rule may hold for a domestic contract and not for an \
international one, for a consumer and not between businesses. Write in English. Don't invent facts that aren't in the \
text; findings support a human decision and are not legal advice.
""" + DATA_RULE

ROUTING_PROMPT = CONTEXT_PROMPT + """
Task: decide which rules each clause must be checked against, from what the clause says and the document as a whole, \
and which rules concern the document as a whole (something it must contain, its form, its parties). Return JSON:
{"clauses": [{"clause_id": str, "rule_ids": [str]}], "document_rule_ids": [str]}
Only use the given clause and rule ids. Leave out a rule that concerns neither a clause nor the document. A rule may \
go to several clauses. Keep each clause's list to the rules that really bear on it."""

CHECK_PROMPT = CONTEXT_PROMPT + """
Task: check {what} against each of its rules. Return JSON:
{{"verdicts": [{{"rule_id": str, "status": str, "reason": str, "excerpt": str, "fix": str, "clause_ids": [str],
  "confidence": number (0-1)}}]}}
status is one of: compliant, partial (complies in part), non_compliant, missing (the document lacks what the rule \
requires), not_applicable (the rule's conditions don't hold here). One verdict per rule given. "reason": one \
sentence. "excerpt": the exact words of the text concerned (empty if missing). "fix": what to change, one sentence \
(empty when compliant). {extra}"""

SUMMARY_PROMPT = CONTEXT_PROMPT + """
Task: from the findings of the check, write for the person deciding whether to sign. Return JSON:
{"executive_summary": str, "recommendation": str, "required_actions": [str]}
executive_summary: at most 3 sentences. recommendation: one sentence. required_actions: at most 5, most urgent first."""


def _rule_brief(rule: Rule) -> dict[str, Any]:
    return {"rule_id": rule.id, "title": rule.title, **({"conditions": rule.conditions} if rule.conditions else {})}


def _rule_full(rule: Rule) -> dict[str, Any]:
    return {"rule_id": rule.id, "title": rule.title, "rule": rule.text, "how_to_check": rule.check_hint,
            **({"conditions": rule.conditions} if rule.conditions else {}), "severity": rule.severity}


def _context(document_type: str, profile: Profile) -> dict[str, Any]:
    return {"document_type": document_type, "profile": profile.model_dump()}


async def _ask[T: BaseModel](messages: list[dict[str, Any]], schema: type[T], what: str, fast: bool = True,
                             light: bool = False) -> T | None:
    """One call, tried twice (a slow or dropped answer happens); None if both fail: the check carries on without it.
    `fast`: the many small calls go to the faster model when one is set (LLM_FAST_MODEL).
    A model that reasoned itself out of an answer is asked again thinking little: an answer in seconds rather than
    another long silence (and a clause left unchecked)."""
    last: LLMError | None = None
    # A verdict's budget is capped: past it, the light retry below answers in seconds instead of a minute of reasoning.
    budget = settings.llm_check_max_tokens if schema is Verdicts else None
    for attempt in range(2):
        try:
            # Cached: the same clause, rules and context are answered from Redis (another contract, a re-run).
            if fast and settings.llm_fast_model:
                return await chat_json(messages, schema, model=settings.llm_fast_model, cached=True, light=light,
                                       max_tokens=budget)
            return await chat_json(messages, schema, cached=True, light=light, max_tokens=budget)
        except OverthoughtError as exc:
            log.warning("compliance: %s overthought (attempt %d): retrying with light reasoning", what, attempt + 1)
            light = True
            last = exc
        except LLMError as exc:
            log.warning("compliance: %s failed (attempt %d): %s", what, attempt + 1, exc)
            last = exc
    log.warning("compliance: %s gave up: %s", what, last)
    return None


async def _check(what: str, extra: str, payload: dict[str, Any], rules: list[Rule]) -> list[Verdict] | None:
    result = await _ask(
        [{"role": "system", "content": CHECK_PROMPT.format(what=what, extra=extra)},
         {"role": "user", "content": json.dumps({**payload, "rules": [_rule_full(r) for r in rules]}, ensure_ascii=False)}],
        Verdicts, what,
    )
    if result is None:
        return None
    wanted = {r.id for r in rules}
    seen: set[str] = set()
    verdicts = []
    for v in result.verdicts:  # only the rules it was given, once each
        if v.rule_id in wanted and v.rule_id not in seen:
            seen.add(v.rule_id)
            verdicts.append(v)
    return verdicts


def _finding(rule: Rule, verdict: Verdict, clauses: dict[str, dict[str, Any]], clause_ids: list[str]) -> dict[str, Any]:
    kind = {"missing": "missing_clause", "partial": "weak_provision"}.get(
        verdict.status, "legal_risk" if rule.policy_type == "Built-in" else "policy_violation")
    return {
        "finding_type": kind,
        "domain": DOMAIN.get(rule.policy_type, "legal" if rule.applies_to else "policy_compliance"),
        "severity": FINDING_SEVERITY.get(rule.severity, "medium") if verdict.status != "partial"
        else {"critical": "high", "high": "medium"}.get(FINDING_SEVERITY.get(rule.severity, "medium"), "low"),
        "impact": IMPACT.get(rule.sanction, "moderate"),
        "confidence_score": verdict.confidence,
        "title": rule.title,
        "description": verdict.reason or rule.title,
        "affected_clauses": [
            {"clause_id": cid, "heading": clauses[cid].get("heading"), **({"excerpt": verdict.excerpt} if verdict.excerpt else {})}
            for cid in clause_ids if cid in clauses
        ],
        "policy_violations": [{"policy_name": rule.policy_name, "requirement": rule.title, "section": rule.key}],
        "remediation_actions": [{"action_type": "amend", "description": verdict.fix,
                                 "priority": 1 if rule.severity == "blocking" else 2 if rule.severity == "major" else 3}]
        if verdict.fix else [],
        "legal_basis": rule.citations,
        "rule_key": rule.key,
    }


@dataclass
class Outcome:
    findings: list[dict[str, Any]]
    score: float
    completeness: float
    missing: list[str]
    summary: Summary
    rules_checked: int
    # Every verdict, for showing each clause with the rules it complies with or breaks (and the document's own).
    clause_checks: dict[str, list[dict[str, Any]]]
    document_checks: list[dict[str, Any]]
    unchecked: list[str]  # clauses whose check failed: shown as not checked, left out of the score
    cache: dict[str, Any] = field(default_factory=dict)  # the verdicts by clause, for the next check
    rechecked: int = 0  # clauses routed and checked this time
    reused: int = 0  # clauses unchanged since the last check: their verdicts kept


def score_of(results: list[tuple[Rule, Verdict]]) -> float:
    """Applicable rules weighted by severity; partial compliance counts half. Nothing applicable: 100."""
    total = earned = 0.0
    for rule, verdict in results:
        weight = SEVERITY_WEIGHT.get(rule.severity, 1)
        if verdict.status == "not_applicable" or weight == 0:
            continue
        total += weight
        earned += weight if verdict.status == "compliant" else weight / 2 if verdict.status == "partial" else 0
    return round(100 * earned / total, 1) if total else 100.0


async def check(document_type: str, profile: Profile, clauses: list[dict[str, Any]], policies: list[Any],
                progress: Any = None, previous: dict[str, Any] | None = None,
                distrust: set[str] | None = None) -> Outcome:
    """The whole check; `progress(percent, message)` is told how far it got. `previous`: the last check's cache:
    clauses whose text is unchanged keep their verdicts (in the same context), and only the others are checked.
    The rules about the whole document are checked every time (an edit anywhere may change them)."""
    async def tell(percent: int, message: str) -> None:
        if progress:
            await progress(percent, message)

    # The model reads the clauses cleaned (no invisible characters, no chat-role markers): untrusted.clean.
    clauses = [{**c, "heading": clean(str(c.get("heading") or "")), "text": clean(str(c.get("text") or ""))}
               for c in clauses]
    rules = [r for r in rules_from(policies) if can_apply(r, profile)]
    by_id = {r.id: r for r in rules}
    by_ref = {r.ref: r for r in rules}
    by_clause = {c["clause_id"]: c for c in clauses}
    context = _context(document_type, profile)
    fingerprint = context_hash(document_type, profile, rules)
    known: dict[str, list[dict[str, Any]]] = (
        previous.get("clauses", {}) if previous and previous.get("context") == fingerprint else {})
    hashes = {c["clause_id"]: clause_hash(c) for c in clauses}
    reused: list[tuple[str, Rule, Verdict]] = []
    for c in clauses:
        for saved in known.get(hashes[c["clause_id"]], []) if hashes[c["clause_id"]] in known else []:
            rule = by_ref.get(saved.get("rule_ref", ""))
            if rule:
                reused.append((c["clause_id"], rule, Verdict(rule_id=rule.id, **{
                    k: saved[k] for k in ("status", "reason", "excerpt", "fix", "confidence") if k in saved})))
    to_check = [c for c in clauses if hashes[c["clause_id"]] not in known]

    await tell(35, f"Matching {len(rules)} rules to {len(to_check)} new or edited clauses"
               + (f" ({len(clauses) - len(to_check)} unchanged)" if known else ""))
    limit = asyncio.Semaphore(CONCURRENCY)
    outline = [{"clause_id": c["clause_id"], "heading": c.get("heading")} for c in clauses]

    async def route(batch: list[dict[str, Any]], first: bool) -> Routing | None:
        async with limit:
            return await _ask(
                [{"role": "system", "content": ROUTING_PROMPT},
                 {"role": "user", "content": json.dumps({
                     **context, "outline": outline,
                     "clauses": [{"clause_id": c["clause_id"], "heading": c.get("heading"), "type": c.get("type"),
                                  "text": (c.get("text") or "")[:400]} for c in batch],
                     "rules": [_rule_brief(r) for r in rules],
                     **({"task": "Only the rules that concern the document as a whole: leave clauses empty."} if first
                        else {"note": "Leave document_rule_ids empty: another call decides them."}),
                 }, ensure_ascii=False)}],
                Routing, "routing", light=True,  # which rules concern which clause: no deep reasoning needed
            )

    batches = [to_check[i:i + ROUTING_BATCH] for i in range(0, len(to_check), ROUTING_BATCH)]
    # The whole-document rules get a call of their own (its clauses: just the outline), so a failed batch of
    # clauses never takes them down too.
    routed = await asyncio.gather(route([], True), *(route(b, False) for b in batches))
    document_routing, routed = routed[0], list(routed[1:])
    unrouted = [c["clause_id"] for b, r in zip(batches, routed) if r is None for c in b]
    clause_rules: dict[str, list[Rule]] = {}
    document_ids: list[str] = []
    for r in routed:
        for cr in (r.clauses if r else []):
            if cr.clause_id in by_clause and cr.clause_id not in unrouted:
                clause_rules.setdefault(cr.clause_id, []).extend(by_id[i] for i in cr.rule_ids if i in by_id)
    document_ids += document_routing.document_rule_ids if document_routing else []
    clause_rules = {cid: list({r.id: r for r in rs}.values()) for cid, rs in clause_rules.items()}  # once each
    document_rules = [by_id[i] for i in dict.fromkeys(document_ids) if i in by_id]
    done = 0

    async def check_clause(clause_id: str, its_rules: list[Rule]) -> list[tuple[str, Rule, Verdict]]:
        nonlocal done
        async with limit:
            clause = by_clause[clause_id]
            verdicts = await _check(
                "this clause", "The clause is one part of the document: the outline shows the rest.",
                {**context, "outline": outline, "clause": {k: clause.get(k) for k in ("clause_id", "heading", "text")}},
                its_rules,
            )
        done += 1
        if verdicts is None:
            unrouted.append(clause_id)
            return []
        await tell(40 + 40 * done // max(len(clause_rules), 1), f"Checked {done} of {len(clause_rules)} clauses")
        return [(clause_id, by_id[v.rule_id], v) for v in verdicts]

    async def check_document() -> list[tuple[str, Rule, Verdict]]:
        if not document_rules:
            return []
        async with limit:
            verdicts = await _check(
                "the document as a whole",
                'Use "missing" when the document lacks what a rule requires; "clause_ids": the clauses concerned.',
                {**context, "clauses": [{k: c.get(k) for k in ("clause_id", "heading", "text")} for c in clauses]},
                document_rules,
            )
        return [("", by_id[v.rule_id], v) for v in verdicts or []]

    checked = await asyncio.gather(
        *(check_clause(cid, rs) for cid, rs in clause_rules.items() if rs), check_document())
    results = reused + [r for batch in checked for r in batch]
    # A clause carrying text aimed at an AI (or hidden text) can't come out "complies" on the model's word: the very
    # text that may have swayed the model is in it. A person checks it (untrusted.inspect).
    results = [(cid, rule, _distrusted(v) if cid in (distrust or set()) and v.status == "compliant" else v)
               for cid, rule, v in results]
    if to_check and len(set(unrouted)) >= len(to_check) and not results:
        raise LLMError("The AI service didn't answer for any clause: try again in a moment")

    findings: list[dict[str, Any]] = []
    clause_checks: dict[str, list[dict[str, Any]]] = {}
    document_checks: list[dict[str, Any]] = []
    for clause_id, rule, verdict in results:
        if verdict.status != "not_applicable":
            check_entry = {"rule_key": rule.key, "title": rule.title, "policy_name": rule.policy_name,
                           "status": verdict.status, "reason": verdict.reason, "severity": rule.severity,
                           "legal_basis": rule.citations}
            if clause_id:
                clause_checks.setdefault(clause_id, []).append(check_entry)
            else:
                document_checks.append({**check_entry, "clause_ids": [i for i in verdict.clause_ids if i in by_clause]})
        if verdict.status in ("non_compliant", "partial", "missing"):
            ids = [clause_id] if clause_id else [i for i in verdict.clause_ids if i in by_clause]
            findings.append(_finding(rule, verdict, by_clause, ids))
    order = {"critical": 0, "high": 1, "medium": 2, "low": 3, "info": 4}
    findings.sort(key=lambda f: order.get(f["severity"], 5))
    for i, f in enumerate(findings):
        f["finding_id"] = f"f{i + 1}"
        f["source"] = "compliance_agent"

    document_results = [(r, v) for cid, r, v in results if not cid]
    applicable_doc = [(r, v) for r, v in document_results if v.status != "not_applicable"]
    missing = [r.title for r, v in document_results if v.status == "missing"]
    completeness = (round(100 * sum(v.status != "missing" for _, v in applicable_doc) / len(applicable_doc), 1)
                    if applicable_doc else 100.0)

    await tell(88, "Writing the summary")
    summary = Summary(executive_summary="No issue was found against the rules that apply to this document.",
                      recommendation="Nothing to fix before signing, as far as the applicable rules go.")
    if findings:
        written = await _ask(
            [{"role": "system", "content": SUMMARY_PROMPT},
             {"role": "user", "content": json.dumps({**context, "findings": [
                 {k: f[k] for k in ("severity", "title", "description")} for f in findings]}, ensure_ascii=False)}],
            Summary, "summary", fast=False,
        )
        summary = written or Summary(
            executive_summary=f"{len(findings)} issue(s) found; the most serious: {findings[0]['title']}.",
            recommendation="Review the findings before signing.",
            required_actions=[f["title"] for f in findings[:5]],
        )
    return Outcome(
        findings=findings, score=score_of([(r, v) for _, r, v in results]), completeness=completeness,
        missing=missing, summary=summary, rules_checked=len({r.id for _, r, v in results if v.status != "not_applicable"}),
        clause_checks=clause_checks, document_checks=document_checks, unchecked=sorted(set(unrouted)),
        cache=_cache(fingerprint, to_check, hashes, results, set(unrouted), known),
        rechecked=len(to_check), reused=len(clauses) - len(to_check),
    )


DISTRUSTED = ("Not confirmed automatically: this clause contains text aimed at AI reviewers or hidden text, so the "
              "automatic verdict can't be trusted. Check it by hand.")


def _distrusted(verdict: Verdict) -> Verdict:
    return verdict.model_copy(update={"status": "partial", "reason": f"{DISTRUSTED} (The model said: {verdict.reason})"
                                      if verdict.reason else DISTRUSTED, "confidence": min(verdict.confidence, 0.3)})


def _cache(fingerprint: str, checked: list[dict[str, Any]], hashes: dict[str, str],
           results: list[tuple[str, Rule, Verdict]], failed: set[str],
           known: dict[str, list[dict[str, Any]]]) -> dict[str, Any]:
    """The verdicts by clause fingerprint, for the next check: kept ones and new ones (a failed clause isn't kept, so
    it's tried again)."""
    clauses: dict[str, list[dict[str, Any]]] = {h: v for cid, h in hashes.items() if (v := known.get(h)) is not None}
    for c in checked:
        if c["clause_id"] not in failed:
            clauses[hashes[c["clause_id"]]] = []
    for clause_id, rule, verdict in results:
        if clause_id and clause_id not in failed and any(c["clause_id"] == clause_id for c in checked):
            clauses[hashes[clause_id]].append({"rule_ref": rule.ref, **verdict.model_dump(
                include={"status", "reason", "excerpt", "fix", "confidence"})})
    return {"context": fingerprint, "clauses": clauses}
