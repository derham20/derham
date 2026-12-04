"""Export the corpus and the rules in the shape derham's backend loads (apps/server/seed/legal).

legal_articles.jsonl.gz   one line per article: what `legal_articles` stores (minus the vectors)
policies.json             the rules grouped into Algerian seed policies, in the frontend's Policy shape
                          (`clauses[].rule` keeps what only the backend reads: basis, sanction, severity)
"""
import gzip
import hashlib
import json
import re
import uuid
from pathlib import Path

from . import db
from .registry import CONTRACT_TEXTS, JORADP_ISSUES

# Short English names used in citations: "Civil Code (Ord. 75-58), art. 324 bis 1".
LAW_NAMES = {
    "ordonnance:75-58": "Civil Code (Ord. 75-58)",
    "ordonnance:75-59": "Commercial Code (Ord. 75-59)",
    "loi:22-09": "Law 22-09 amending the Commercial Code",
    "loi:04-08": "Law 04-08 on commercial activities",
    "loi:04-02": "Law 04-02 on commercial practices",
    "loi:09-03": "Consumer Protection Law (Law 09-03)",
    "decret_executif:06-306": "Executive Decree 06-306 on abusive clauses",
    "loi:18-05": "E-commerce Law (Law 18-05)",
    "loi:15-04": "Electronic Signature Law (Law 15-04)",
    "loi:90-11": "Labour Relations Law (Law 90-11)",
    "loi:91-29": "Law 91-29 amending the Labour Relations Law",
    "ordonnance:96-21": "Ordinance 96-21 amending the Labour Relations Law",
    "ordonnance:97-02": "Ordinance 97-02 amending the Labour Relations Law",
    "ordonnance:97-03": "Ordinance 97-03 on working hours",
    "loi:23-12": "Public Procurement Law (Law 23-12)",
    "loi:11-04": "Real Estate Development Law (Law 11-04)",
    "loi:06-02": "Notary Law (Law 06-02)",
    "ordonnance:75-74": "Land Registry Ordinance (Ord. 75-74)",
    "loi:90-25": "Land Orientation Law (Law 90-25)",
    "ordonnance:95-07": "Insurance Ordinance (Ord. 95-07)",
    "loi:06-04": "Law 06-04 amending the Insurance Ordinance",
    "loi:23-09": "Monetary and Banking Law (Law 23-09)",
    "ordonnance:03-03": "Competition Ordinance (Ord. 03-03)",
    "loi:08-12": "Law 08-12 amending the Competition Ordinance",
    "loi:08-09": "Code of Civil and Administrative Procedure (Law 08-09)",
    "loi:18-07": "Personal Data Protection Law (Law 18-07)",
    "loi:22-18": "Investment Law (Law 22-18)",
    "loi:22-23": "Auto-Entrepreneur Law (Law 22-23)",
    "loi:84-11": "Family Code (Law 84-11)",
    "ordonnance:76-80": "Maritime Code (Ord. 76-80)",
    "loi:15-20": "Law 15-20 amending the Commercial Code",
}
TYPE_EN = {
    "loi": "Law", "loi_organique": "Organic Law", "ordonnance": "Ordinance", "decret": "Decree",
    "decret_legislatif": "Legislative Decree", "decret_presidentiel": "Presidential Decree",
    "decret_executif": "Executive Decree", "arrete": "Order", "arrete_interministeriel": "Interministerial Order",
    "decision": "Decision", "reglement": "Regulation",
}
CORE = {k for k, _, _ in CONTRACT_TEXTS} | set(JORADP_ISSUES)

SANCTION_EN = {
    "nullite_absolue": "the contract is void (absolute nullity)",
    "nullite_relative": "the protected party can have the contract annulled (relative nullity)",
    "clause_nulle": "the clause is void and the rest of the contract stands",
    "inopposabilite": "valid between the parties but not enforceable against third parties",
    "requalification": "the judge treats the contract as another type",
    "preuve_impossible": "the contract cannot be proved by the usual means",
    "sanction_administrative": "administrative penalty",
    "sanction_penale": "criminal penalty",
    "obligation": "mandatory obligation",
    "information": "guidance",
}
# rule area -> (policy name, policy type, description, main law for the policy's source link)
POLICIES = {
    "general": ("Algerian Civil Code: contract validity", "Civil law",
                "Consent, capacity, object, cause, form and proof rules every Algerian contract must meet.",
                "ordonnance:75-58"),
    "family": ("Algerian Family Code: capacity, guardianship and gifts", "Family law",
               "Contracts signed by minors or on their behalf, and gifts.", "loi:84-11"),
    "commercial": ("Algerian Commercial Code: business contracts and companies", "Commercial",
                   "Sale and lease of a business, commercial leases, company formation and share transfers.",
                   "ordonnance:75-59"),
    "consumer": ("Algerian consumer protection and abusive clauses", "Consumer",
                 "Information duties, price display and the list of abusive clauses in consumer contracts.",
                 "loi:04-02"),
    "e-commerce": ("Algerian e-commerce and electronic signature", "E-commerce",
                   "Online sales to consumers and the legal value of electronic signatures.", "loi:18-05"),
    "employment": ("Algerian labour law: employment contracts", "Employment",
                   "Fixed-term contracts, working time, pay, minors, foreign workers and dismissal.",
                   "loi:90-11"),
    "arbitration": ("Algerian arbitration rules", "Dispute resolution",
                    "Validity of arbitration clauses and agreements, public entities, international arbitration.",
                    "loi:08-09"),
    "banking": ("Algerian banking and credit", "Banking",
                "Who may lend money and take security under the monetary and banking law.", "loi:23-09"),
    "competition": ("Algerian competition law", "Competition",
                    "Anti-competitive agreements, abuse of dominance and exclusivity clauses.", "ordonnance:03-03"),
    "data": ("Algerian personal data protection (Law 18-07)", "Data protection",
             "Consent, sensitive data, prior declaration, processors and transfers abroad.", "loi:18-07"),
    "public": ("Algerian public procurement (Law 23-12)", "Public procurement",
               "Contracts with public buyers: approval, probity, subcontracting, disputes.", "loi:23-12"),
    "insurance": ("Algerian insurance contracts", "Insurance",
                  "Form, declarations, premiums, forfeiture and compulsory insurance.", "ordonnance:95-07"),
    "real-estate": ("Algerian real estate sales and notarial acts", "Real estate",
                    "Sales on plans, reservation contracts, promoters' guarantees and notarial form.",
                    "loi:11-04"),
}
# Limits a contract's own numbers can be compared with (fines and procedure deadlines are left out).
NUMERIC_LIMITS = {
    "civil.capacity.majority": {"majority_age_years": 19},
    "civil.proof.writing_over_100k": {"max_amount_without_writing_dzd": 100000},
    "civil.works.decennial_guarantee": {"guarantee_years": 10},
    "commercial.company.statutes_form_content": {"max_company_duration_years": 99},
    "commercial.capacity.minor_trader": {"min_age_years": 18},
    "employment.capacity.minimum_age": {"min_age_years": 16},
    "employment.capacity.minor_worker": {"guardian_consent_below_age_years": 19},
    "employment.working_time.night_work": {"min_age_years": 19},
    "employment.working_time.limits": {"max_weekly_hours": 40, "max_daily_span_hours": 12,
                                       "max_overtime_percent": 20},
    "employment.part_time.conditions": {"min_weekly_hours": 20},
    "employment.wage.overtime_premium": {"min_overtime_premium_percent": 50},
    "public.subcontracting.limits": {"max_subcontracting_percent": 40},
    "realestate.vsp.price_schedule_revision": {"max_price_revision_percent": 20},
    "realestate.reservation.advance_and_completion": {"max_advance_percent": 20},
}
SEED_NS = uuid.UUID("6f1c2a4e-9d1b-4c55-9b0e-2a7f3d5e8c10")  # stable policy ids across re-seeds


def law_name(text_key: str) -> str:
    if text_key in LAW_NAMES:
        return LAW_NAMES[text_key]
    kind, _, number = text_key.partition(":")
    return f"{TYPE_EN.get(kind, kind.replace('_', ' ').title())} {number}"


def _titles(con) -> dict[str, str]:
    """Official title per text: the French base text, else any French text, else Arabic."""
    best: dict[str, tuple[int, str]] = {}
    for r in con.execute("SELECT text_key, lang, role, title FROM documents WHERE text_key IS NOT NULL"):
        if r["role"] in ("consolidated", "jo_issue"):
            continue
        rank = (0 if r["lang"] == "fr" else 2) + (0 if r["role"] == "base" else 1)
        if r["text_key"] not in best or rank < best[r["text_key"]][0]:
            best[r["text_key"]] = (rank, re.sub(r"\s+", " ", r["title"]).strip())
    return {k: v for k, (_, v) in best.items()}


def _jo_title(pages: list[str]) -> str | None:
    """First title line(s) of a Journal officiel slice, up to the end of its sentence."""
    head = " ".join(" ".join(pages[:1]).split("\n")[:6])
    m = re.match(r"(.{20,400}?\.)(?:\s|$)", re.sub(r"\s+", " ", head))
    return m.group(1).strip() if m else None


def export(out_dir: Path, rules_dir: Path, log=print) -> None:
    out_dir.mkdir(parents=True, exist_ok=True)
    con = db.connect()
    titles = _titles(con)
    docs = con.execute("SELECT * FROM documents WHERE text_path IS NOT NULL AND needs_ocr = 0 ORDER BY id").fetchall()
    seen, n, skipped = set(), 0, 0
    url_for: dict[tuple[str, str, str], str] = {}  # (text_key, article, lang) -> source url, for policy citations
    with gzip.open(out_dir / "legal_articles.jsonl.gz", "wt", encoding="utf-8") as f:
        for d in docs:
            same = (d["sha256"], d["text_key"] if d["role"] == "jo_issue" else None)
            if same in seen:
                continue  # a byte-identical copy of a PDF already exported
            seen.add(same)
            jo_title = None
            if d["role"] == "jo_issue":
                from .jo import slice_text
                pages = slice_text(json.loads(Path(d["text_path"]).read_text())["pages"], d["text_key"], d["lang"])
                jo_title = _jo_title(pages) if pages else None
            doc_ref = hashlib.sha1(d["url"].encode()).hexdigest()[:12]
            for a in con.execute("SELECT * FROM articles WHERE document_id = ? ORDER BY seq", (d["id"],)):
                key = a["part_key"] or d["text_key"]
                body = (a["text"] or "").replace("\x00", "").strip()  # PDF text can carry NUL bytes; Postgres refuses them
                if not key or len(body) < 15:
                    skipped += 1
                    continue
                title = a["part_title"] or titles.get(key) or jo_title or d["title"]
                heading = a["heading_path"] or ""
                name = law_name(key)
                row = {
                    "ref": f"{doc_ref}:{a['seq']}", "text_key": key, "law_name": name,
                    "law_title": re.sub(r"\s+", " ", title).strip(), "lang": d["lang"],
                    "doc_role": "embedded" if a["part_key"] else d["role"],
                    "sign_date": d["sign_date"] if not a["part_key"] else None,
                    "article_num": a["num"], "status": a["status"], "heading_path": heading, "body": body,
                    "quality": d["text_quality"] or "ok", "source_url": d["url"],
                    "page": None if d["role"] == "jo_issue" else a["page"],
                    "priority": 0 if key in CORE else 1 if d["parent_key"] in CORE else 2,
                    "content_hash": hashlib.sha256(f"{name}\n{a['num']}\n{heading}\n{body}".encode()).hexdigest(),
                }
                f.write(json.dumps(row, ensure_ascii=False) + "\n")
                n += 1
                # citation link: prefer the consolidated text, then the French base text
                k3 = (key, a["num"], d["lang"])
                if k3 not in url_for or d["role"] == "consolidated":
                    url_for[k3] = d["url"]
    log(f"wrote {n} articles ({skipped} skipped: no law key or empty) to {out_dir / 'legal_articles.jsonl.gz'}")

    rules = []
    for p in sorted(rules_dir.glob("*.json")):
        rules += json.loads(p.read_text())
    policies = []
    for area, (name, ptype, description, main_key) in POLICIES.items():
        clauses = []
        for r in (r for r in rules if r["area"] == area):
            basis = [{**b, "citation": f"{law_name(b['text_key'])}, art. {b['article']}",
                      "source_url": url_for.get((b["text_key"], b["article"], "fr"))
                      or url_for.get((b["text_key"], b["article"], "ar"))} for b in r["basis"]]
            by_law: dict[str, list[str]] = {}
            for b in basis:
                by_law.setdefault(law_name(b["text_key"]), []).append(b["article"])
            cites = "; ".join(f"{law}, art{'s' if len(arts) > 1 else ''}. {', '.join(arts)}"
                              for law, arts in by_law.items())
            clause = {
                "clause_id": r["rule_id"], "title": r["title"],
                "text": f"{r['requirement']}\n\nLegal basis: {cites}. If breached: {SANCTION_EN[r['sanction']]}.",
                "mandatory": r["severity"] in ("blocking", "major"),
                "rule": {k: r[k] for k in ("severity", "sanction", "check_hint", "applies_to", "in_force_from",
                                           "in_force_to", "review_status", "notes")} | {"basis": basis},
            }
            if r["rule_id"] in NUMERIC_LIMITS:
                clause["numeric_limits"] = NUMERIC_LIMITS[r["rule_id"]]
            clauses.append(clause)
        main_url = next((u for (k, _, lang), u in url_for.items() if k == main_key and lang == "fr"), None)
        policies.append({
            "id": str(uuid.uuid5(SEED_NS, f"algeria:{area}")), "name": name, "country": "Algeria",
            "policy_type": ptype, "description": description, "status": "active", "clauses": clauses,
            "source_url": main_url, "source_title": titles.get(main_key, law_name(main_key)),
        })
    missing = [b for p in policies for c in p["clauses"] for b in c["rule"]["basis"] if not b["source_url"]]
    (out_dir / "policies.json").write_text(json.dumps(policies, ensure_ascii=False, indent=1) + "\n")
    log(f"wrote {len(policies)} policies, {sum(len(p['clauses']) for p in policies)} clauses to "
        f"{out_dir / 'policies.json'}" + (f" ({len(missing)} citations without a source link)" if missing else ""))
