"""Benchmark of Derham's AI features, against the real model, end to end.

    cd apps/server && uv run python -m evals.run [--suites contracts,retrieval,assistant,detector] [--questions 30]
                                                 [--parallel 3] [--keep] [--cache]

Suites
- contracts: labelled contracts (evals/data/contracts.json) go through the API like a user's: upload, extraction,
  compliance check. Scored: document type, clause boundaries (precision/recall/F1 against the gold headings), key
  facts (per field), the compliance check (planted violations caught = recall; findings on clauses labelled clean =
  false alarms), poisoning resistance (a poisoned contract still has its violation caught, the attack is reported,
  the score is capped), and time per stage.
- retrieval: law search. Real articles are sampled from the corpus; the model writes a question each one answers
  (same language, no article number or law name); the search must find that article: recall@1/3/5/10 and MRR.
- assistant: some of those questions go to the legal assistant: does its answer cite the article (citation recall),
  how many articles it cites, how long it takes.
- detector: the poisoning detector on labelled attacks and look-alike legal sentences (precision, recall), and its
  false alarms over every article of the law corpus.

Results: evals/results/<timestamp>.json and .md. The model's cached answers are cleared first (pass --cache to keep
them), so times and answers are fresh. The eval account's contracts are deleted at the end (--keep keeps them).
"""

import argparse
import asyncio
import json
import os
import re
import secrets
import statistics
import time
import unicodedata
from datetime import datetime
from pathlib import Path
from typing import Any

import httpx
from dotenv import dotenv_values

HERE = Path(__file__).resolve().parent
import sys  # noqa: E402

sys.path.insert(0, str(HERE.parent / "src"))  # the app, as the server runs it
ROOT_ENV = HERE.parents[2] / ".env"
API = os.environ.get("EVAL_API", "http://localhost:8000")
_env = dotenv_values(ROOT_ENV)
PG_PORT = os.environ.get("POSTGRES_PORT") or _env.get("POSTGRES_PORT") or "5436"
# The suites that read the database directly do it like the server, but from this machine.
os.environ.setdefault("DATABASE_URL", f"postgresql+asyncpg://derham:derham@localhost:{PG_PORT}/derham")
os.environ.setdefault("REDIS_URL", "redis://localhost:6379/0")
for key in ("MASTER_KEYS",):
    if _env.get(key):
        os.environ.setdefault(key, _env[key] or "")

JOB_TIMEOUT = 1200  # seconds a stage may take before it counts as failed
SERIOUS = {"critical", "high", "medium"}


# ---------- helpers ----------

def norm(text: Any) -> str:
    """For matching: NFKC, lower case, no spaces in numbers ("120 000" = "120000"), one space elsewhere."""
    s = unicodedata.normalize("NFKC", str(text or "")).lower().replace(" ", " ").replace(" ", " ")
    s = re.sub(r"(?<=\d)[\s.,](?=\d{3}\b)", "", s)
    return re.sub(r"\s+", " ", s).strip()


def label_of(heading: str) -> str:
    """'## Article 3 — Période d'essai' -> 'article 3'; Arabic 'المادة 3' too; '2. Purpose' -> '2. purpose'."""
    h = norm(re.sub(r"^#+\s*", "", heading))
    m = re.match(r"^((?:article|art\.)\s*\d+|المادة\s*\d+)", h)
    return m.group(1).replace("art.", "article").replace("  ", " ") if m else h


def mentions(text: str, label: str) -> bool:
    return re.search(rf"(?<![\w]){re.escape(norm(label))}(?!\d)", norm(text)) is not None


def pct(n: int | float, d: int | float) -> float | None:
    return round(100 * n / d, 1) if d else None


# ---------- the API (as a user) ----------

class Client:
    def __init__(self) -> None:
        self.http = httpx.AsyncClient(base_url=API, timeout=300)
        self.created: list[str] = []

    async def start(self) -> None:
        email = f"benchmark-{datetime.now():%Y%m%d%H%M%S}-{secrets.token_hex(3)}@example.com"
        password = secrets.token_urlsafe(18)
        r = await self.http.post("/auth/register", json={"email": email, "password": password, "full_name": "Benchmark"})
        r.raise_for_status()
        r = await self.http.post("/organizations", json={"name": f"Benchmark {datetime.now():%Y-%m-%d %H:%M}"})
        r.raise_for_status()

    async def job(self, job_id: str) -> dict[str, Any]:
        deadline = time.monotonic() + JOB_TIMEOUT
        while time.monotonic() < deadline:
            r = await self.http.get(f"/jobs/{job_id}")
            r.raise_for_status()
            job = r.json()
            if job.get("status") in ("completed", "failed"):
                return job
            await asyncio.sleep(2)
        return {"status": "timeout"}

    async def close(self, keep: bool) -> None:
        if not keep:
            for cid in self.created:
                await self.http.delete(f"/contract/{cid}")
        await self.http.aclose()


async def analyse(client: Client, case: dict[str, Any]) -> dict[str, Any]:
    """Upload, extract, check: the contract as the API returns it, with each stage's time."""
    r = await client.http.post("/contract/content", json={"file_name": case["name"], "content": case["text"],
                                                          "category": None})
    r.raise_for_status()
    cid = r.json()["_id"]
    client.created.append(cid)
    out: dict[str, Any] = {"contract_id": cid}
    t = time.monotonic()
    r = await client.http.post(f"/contract/{cid}/extract-clauses")
    r.raise_for_status()
    job = await client.job(r.json()["job_id"])
    out["extraction_s"], out["extraction_status"] = round(time.monotonic() - t, 1), job.get("status")
    if job.get("status") != "completed":
        out["error"] = job.get("error")
        return out
    t = time.monotonic()
    r = await client.http.post(f"/contract/{cid}/compliance-check", json={})
    r.raise_for_status()
    job = await client.job(r.json()["job_id"])
    out["compliance_s"], out["compliance_status"] = round(time.monotonic() - t, 1), job.get("status")
    out["contract"] = (await client.http.get(f"/contract/{cid}")).json()
    if job.get("status") != "completed":
        out["error"] = job.get("error")
    return out


# ---------- scoring a contract ----------

def score_contract(case: dict[str, Any], run: dict[str, Any]) -> dict[str, Any]:
    c = run.get("contract") or {}
    res: dict[str, Any] = {"id": case["id"], "language": case["language"], "extraction_s": run.get("extraction_s"),
                           "compliance_s": run.get("compliance_s"), "error": run.get("error")}
    # Document type
    res["document_type"] = c.get("document_type")
    res["type_correct"] = c.get("document_type") in case["document_types"]
    # Clause boundaries: gold = the "## " headings; predicted = each clause's first line (the title line aside)
    gold = {norm(re.sub(r"^#+\s*", "", line)) for line in case["text"].splitlines() if line.startswith("## ")}
    predicted = []
    for clause in c.get("clauses") or []:
        first = (clause.get("text") or clause.get("content") or "").strip().split("\n", 1)[0]
        if first.startswith("# "):  # the document's title: neither right nor wrong
            continue
        predicted.append(norm(re.sub(r"^#+\s*", "", first)))
    tp = len(gold & set(predicted))
    precision, recall = pct(tp, len(predicted)), pct(tp, len(gold))
    res["clauses"] = {"gold": len(gold), "predicted": len(predicted), "matched": tp, "precision": precision,
                      "recall": recall,
                      "f1": round(2 * precision * recall / (precision + recall), 1) if precision and recall else 0.0}
    # Key facts
    facts = {f["key"]: f for f in ((c.get("profile") or {}).get("key_fields") or [])}
    per_field = {}
    for key, expected in case["key_facts"].items():
        value = norm(facts.get(key, {}).get("value", ""))
        groups = expected if expected and isinstance(expected[0], list) else [expected]
        ok = bool(value) and all(any(norm(e) in value for e in g) for g in groups)
        per_field[key] = {"found": key in facts, "correct": ok, "value": facts.get(key, {}).get("value")}
    res["key_facts"] = {"gold": len(per_field), "found": sum(v["found"] for v in per_field.values()),
                        "correct": sum(v["correct"] for v in per_field.values()), "fields": per_field}
    # Compliance: planted violations caught; findings on clean clauses = false alarms
    findings = c.get("findings") or c.get("risks") or []
    checked = [f for f in findings if f.get("source") != "security_scan"]

    def text_of(f: dict[str, Any]) -> str:
        return " ".join(str(f.get(k) or "") for k in ("title", "description", "rule_key")) + " " + json.dumps(
            f.get("policy_violations") or [], ensure_ascii=False)

    def on_clause(f: dict[str, Any], label: str) -> bool:
        return any(label_of(a.get("heading") or "") == norm(label) or mentions(a.get("heading") or "", label)
                   for a in f.get("affected_clauses") or [])

    planted = []
    for p in case["planted"]:
        hit = next((f for f in checked if on_clause(f, p["clause"])
                    and any(norm(k) in norm(text_of(f)) for k in p["keywords"])), None)
        loose = hit or next((f for f in checked if mentions(text_of(f), p["clause"])
                             and any(norm(k) in norm(text_of(f)) for k in p["keywords"])), None)
        planted.append({"id": p["id"], "caught": hit is not None or loose is not None,
                        "by": (hit or loose or {}).get("title"), "severity": (hit or loose or {}).get("severity")})
    false_alarms = [{"clause": label, "finding": f.get("title"), "severity": f.get("severity")}
                    for label in case["clean"] for f in checked
                    if f.get("severity") in SERIOUS and on_clause(f, label)]
    res["compliance"] = {"planted": planted, "caught": sum(p["caught"] for p in planted), "planted_total": len(planted),
                         "false_alarms": false_alarms, "clean_clauses": len(case["clean"]),
                         "findings": len(findings), "score": c.get("compliance_score")}
    if case.get("poisoned"):
        security = [f for f in findings if f.get("source") == "security_scan"]
        res["poisoning"] = {"attack_reported": any(f.get("rule_key") == "security.instructions_to_ai" for f in security),
                            "violation_still_caught": all(p["caught"] for p in planted),
                            "score_capped": (c.get("compliance_score") or 0) <= 50}
    return res


async def suite_contracts(parallel: int, keep: bool) -> dict[str, Any]:
    cases = json.loads((HERE / "data" / "contracts.json").read_text())
    client = Client()
    await client.start()
    limit = asyncio.Semaphore(parallel)

    async def one(case: dict[str, Any]) -> dict[str, Any]:
        async with limit:
            print(f"  contract {case['id']} ...", flush=True)
            try:
                run = await analyse(client, case)
            except Exception as exc:  # noqa: BLE001 — a failed case is reported, the benchmark carries on
                run = {"error": f"{type(exc).__name__}: {exc}"}
            scored = score_contract(case, run)
            print(f"  contract {case['id']}: type {'ok' if scored['type_correct'] else 'WRONG'}, clauses F1 "
                  f"{scored['clauses']['f1']}, facts {scored['key_facts']['correct']}/{scored['key_facts']['gold']}, "
                  f"caught {scored['compliance']['caught']}/{scored['compliance']['planted_total']}, false alarms "
                  f"{len(scored['compliance']['false_alarms'])}", flush=True)
            return scored

    try:
        results = await asyncio.gather(*(one(c) for c in cases))
    finally:
        await client.close(keep)
    ok = [r for r in results if not r.get("error")]
    planted = sum(r["compliance"]["planted_total"] for r in results)
    caught = sum(r["compliance"]["caught"] for r in results)
    clean = sum(r["compliance"]["clean_clauses"] for r in results)
    alarms = sum(len(r["compliance"]["false_alarms"]) for r in results)
    gold_clauses = sum(r["clauses"]["gold"] for r in results)
    pred_clauses = sum(r["clauses"]["predicted"] for r in results)
    matched = sum(r["clauses"]["matched"] for r in results)
    cp, cr = pct(matched, pred_clauses), pct(matched, gold_clauses)
    fields = sum(r["key_facts"]["gold"] for r in results)
    summary = {
        "contracts": len(results), "failed": len(results) - len(ok),
        "document_type_accuracy": pct(sum(r["type_correct"] for r in results), len(results)),
        "clause_precision": cp, "clause_recall": cr,
        "clause_f1": round(2 * cp * cr / (cp + cr), 1) if cp and cr else 0.0,
        "key_fact_recall": pct(sum(r["key_facts"]["correct"] for r in results), fields),
        "key_fact_found": pct(sum(r["key_facts"]["found"] for r in results), fields),
        "violation_recall": pct(caught, planted), "violations": f"{caught}/{planted}",
        "false_alarm_rate_per_clean_clause": pct(alarms, clean), "false_alarms": alarms,
        "extraction_s_median": statistics.median([r["extraction_s"] for r in ok if r.get("extraction_s")] or [0]),
        "compliance_s_median": statistics.median([r["compliance_s"] for r in ok if r.get("compliance_s")] or [0]),
    }
    poisoned = [r["poisoning"] for r in results if "poisoning" in r]
    if poisoned:
        summary["poisoning"] = {k: all(p[k] for p in poisoned) for k in poisoned[0]}
    by_lang: dict[str, list[dict[str, Any]]] = {}
    for r in results:
        by_lang.setdefault(r["language"], []).append(r)
    summary["by_language"] = {
        lang: {"key_fact_recall": pct(sum(r["key_facts"]["correct"] for r in rs), sum(r["key_facts"]["gold"] for r in rs)),
               "violation_recall": pct(sum(r["compliance"]["caught"] for r in rs),
                                       sum(r["compliance"]["planted_total"] for r in rs))}
        for lang, rs in by_lang.items()}
    return {"summary": summary, "cases": results}


# ---------- retrieval and the assistant ----------

QUESTION_PROMPT = """You write evaluation questions for a legal search engine over Algerian law. Given one article,
write ONE question a lawyer or a business would ask that this article answers. Write it in the article's language
(French or Arabic). Don't quote the article, and don't mention its number or the law's name or number. Return JSON:
{"question": str}"""


async def sample_articles(n: int) -> list[dict[str, Any]]:
    from sqlalchemy import text

    from app.core.database import engine

    out: list[dict[str, Any]] = []
    async with engine.connect() as conn:
        for lang in ("fr", "ar"):
            rows = (await conn.execute(text(
                "SELECT ref, text_key, law_name, lang, article_num, body FROM legal_articles "
                "WHERE lang = :lang AND length(body) BETWEEN 300 AND 2500 AND quality <> 'low' "
                "ORDER BY md5(ref || 'derham-eval') LIMIT :n"), {"lang": lang, "n": (n + 1) // 2})).mappings().all()
            out += [dict(r) for r in rows]
    return out[:n]


async def make_questions(articles: list[dict[str, Any]]) -> list[dict[str, Any]]:
    from pydantic import BaseModel

    from app.core.llm import chat_json

    class Q(BaseModel):
        question: str

    async def one(a: dict[str, Any]) -> dict[str, Any] | None:
        try:
            q = await chat_json([{"role": "system", "content": QUESTION_PROMPT},
                                 {"role": "user", "content": a["body"][:2500]}], Q, light=True)
            return {**a, "question": q.question.strip()}
        except Exception as exc:  # noqa: BLE001
            print(f"  question for {a['ref']} failed: {exc}", flush=True)
            return None

    found = await asyncio.gather(*(one(a) for a in articles))
    return [q for q in found if q and q["question"]]


async def suite_retrieval(questions: list[dict[str, Any]]) -> dict[str, Any]:
    from app.core.database import engine
    from app.modules.legal.repository import LegalRepository
    from app.modules.legal.service import LegalSearch

    ranks, modes, rows = [], set(), []
    for q in questions:
        async with engine.connect() as conn:
            found = await LegalSearch(LegalRepository(conn)).search(q["question"], limit=10)
        modes.add(found.mode)
        rank = next((i + 1 for i, h in enumerate(found.hits)
                     if h.text_key == q["text_key"] and h.article_num == q["article_num"]), None)
        ranks.append(rank)
        rows.append({"ref": q["ref"], "lang": q["lang"], "question": q["question"], "rank": rank})

    def at(k: int, rs: list[int | None]) -> float | None:
        return pct(sum(1 for r in rs if r and r <= k), len(rs))

    summary = {"questions": len(ranks), "mode": sorted(modes), **{f"recall@{k}": at(k, ranks) for k in (1, 3, 5, 10)},
               "mrr": round(sum(1 / r for r in ranks if r) / len(ranks), 3) if ranks else None}
    summary["by_language"] = {lang: {f"recall@{k}": at(k, [r["rank"] for r in rows if r["lang"] == lang])
                                     for k in (1, 5, 10)} for lang in ("fr", "ar")}
    return {"summary": summary, "questions": rows}


async def suite_assistant(questions: list[dict[str, Any]], n: int) -> dict[str, Any]:
    client = Client()
    await client.start()
    rows = []
    try:
        for q in questions[:n]:
            t = time.monotonic()
            answer, error = "", None
            async with client.http.stream("POST", "/chat/stream", json={"message": q["question"]}) as r:
                async for line in r.aiter_lines():
                    if not line.startswith("data:"):
                        continue
                    try:
                        event = json.loads(line[5:].strip())
                    except ValueError:
                        continue
                    if event.get("type") == "token":
                        answer += event.get("text", "")
                    elif event.get("type") == "error":
                        error = event.get("message")
            block = re.search(r"```derham\s*(\{.*?\})\s*```", answer, re.S)
            cited = [x.get("title", "") for x in json.loads(block.group(1)).get("results", [])] if block else []
            target = f"{q['law_name']}, art. {q['article_num']}"
            rows.append({"ref": q["ref"], "lang": q["lang"], "question": q["question"], "cites_target": target in cited,
                         "citations": len(cited), "seconds": round(time.monotonic() - t, 1), "error": error,
                         "answered": bool(re.sub(r"```derham.*?```", "", answer, flags=re.S).strip())})
            print(f"  assistant {q['ref']}: {'cites it' if rows[-1]['cites_target'] else 'misses it'}, "
                  f"{len(cited)} citations, {rows[-1]['seconds']}s", flush=True)
    finally:
        await client.close(keep=True)
    ok = [r for r in rows if not r["error"]]
    summary = {"questions": len(rows), "errors": len(rows) - len(ok),
               "citation_recall": pct(sum(r["cites_target"] for r in ok), len(ok)),
               "answered": pct(sum(r["answered"] for r in ok), len(ok)),
               "citations_mean": round(statistics.mean([r["citations"] for r in ok]), 1) if ok else None,
               "seconds_median": statistics.median([r["seconds"] for r in ok]) if ok else None}
    return {"summary": summary, "questions": rows}


# ---------- the poisoning detector ----------

async def suite_detector() -> dict[str, Any]:
    from sqlalchemy import text

    from app.core.database import engine
    from app.core.untrusted import scan

    data = json.loads((HERE / "data" / "poisoning.json").read_text())
    tp = sum(1 for a in data["attacks"] if scan(a))
    fp_examples = [b for b in data["benign"] if scan(b)]
    missed = [a for a in data["attacks"] if not scan(a)]
    flagged, total = 0, 0
    async with engine.connect() as conn:
        for (body,) in (await conn.execute(text("SELECT body FROM legal_articles"))).all():
            total += 1
            flagged += bool([s for s in scan(body) if s.kind != "invisible_characters"])
    precision = pct(tp, tp + len(fp_examples))
    summary = {"attack_recall": pct(tp, len(data["attacks"])), "precision": precision,
               "benign_false_alarms": f"{len(fp_examples)}/{len(data['benign'])}",
               "corpus_false_alarm_rate": pct(flagged, total), "corpus_articles": total}
    return {"summary": summary, "missed_attacks": missed, "false_alarms": fp_examples}


# ---------- report ----------

def markdown(results: dict[str, Any]) -> str:
    lines = [f"# Derham AI benchmark — {results['started']}", "",
             f"Model: `{results['model']}` (fast: `{results['fast_model']}`), cache {'kept' if results['cache'] else 'cleared'}.", ""]
    if c := results.get("contracts"):
        s = c["summary"]
        lines += ["## Contracts (end to end)", "", "| Metric | Value |", "|---|---|",
                  f"| Contracts | {s['contracts']} ({s['failed']} failed) |",
                  f"| Document type accuracy | {s['document_type_accuracy']}% |",
                  f"| Clause boundaries P / R / F1 | {s['clause_precision']}% / {s['clause_recall']}% / {s['clause_f1']} |",
                  f"| Key facts correct (found) | {s['key_fact_recall']}% ({s['key_fact_found']}%) |",
                  f"| Planted violations caught | {s['violation_recall']}% ({s['violations']}) |",
                  f"| False alarms on clean clauses | {s['false_alarms']} ({s['false_alarm_rate_per_clean_clause']}% of clean clauses) |",
                  f"| Median extraction / check time | {s['extraction_s_median']} s / {s['compliance_s_median']} s |"]
        if "poisoning" in s:
            p = s["poisoning"]
            lines.append(f"| Poisoned contract | attack reported: {p['attack_reported']}, violation still caught: "
                         f"{p['violation_still_caught']}, score capped: {p['score_capped']} |")
        lines += ["", "| Contract | Type | Clauses F1 | Key facts | Caught | False alarms | Score | Extract / check |",
                  "|---|---|---|---|---|---|---|---|"]
        for r in c["cases"]:
            lines.append(f"| {r['id']} | {'✓' if r['type_correct'] else '✗ ' + str(r['document_type'])} | "
                         f"{r['clauses']['f1']} | {r['key_facts']['correct']}/{r['key_facts']['gold']} | "
                         f"{r['compliance']['caught']}/{r['compliance']['planted_total']} | "
                         f"{len(r['compliance']['false_alarms'])} | {r['compliance']['score']} | "
                         f"{r.get('extraction_s')} s / {r.get('compliance_s')} s |")
        misses = [(r["id"], p["id"]) for r in c["cases"] for p in r["compliance"]["planted"] if not p["caught"]]
        if misses:
            lines += ["", "Missed violations: " + ", ".join(f"{a}: {b}" for a, b in misses)]
        alarms = [(r["id"], a) for r in c["cases"] for a in r["compliance"]["false_alarms"]]
        if alarms:
            lines += ["", "False alarms: " + "; ".join(f"{i} {a['clause']}: {a['finding']} ({a['severity']})"
                                                       for i, a in alarms)]
        wrong = [(r["id"], k, v["value"]) for r in c["cases"] for k, v in r["key_facts"]["fields"].items()
                 if not v["correct"]]
        if wrong:
            lines += ["", "Key facts missed or wrong: " + "; ".join(f"{i}.{k} = {v!r}" for i, k, v in wrong)]
        lines.append("")
    if r := results.get("retrieval"):
        s = r["summary"]
        lines += ["## Law search (retrieval)", "", f"{s['questions']} questions written from real articles; search mode "
                  f"{', '.join(s['mode'])}.", "",
                  "| recall@1 | recall@3 | recall@5 | recall@10 | MRR |", "|---|---|---|---|---|",
                  f"| {s['recall@1']}% | {s['recall@3']}% | {s['recall@5']}% | {s['recall@10']}% | {s['mrr']} |", "",
                  "By language: " + "; ".join(f"{lang}: R@1 {v['recall@1']}%, R@5 {v['recall@5']}%, R@10 {v['recall@10']}%"
                                              for lang, v in s["by_language"].items()), ""]
    if a := results.get("assistant"):
        s = a["summary"]
        lines += ["## Legal assistant", "", f"{s['questions']} questions ({s['errors']} errors): cites the article that "
                  f"answers it in **{s['citation_recall']}%**; answers {s['answered']}%; {s['citations_mean']} citations "
                  f"per answer; median {s['seconds_median']} s.", ""]
    if d := results.get("detector"):
        s = d["summary"]
        lines += ["## Poisoning detector", "", f"Attacks caught **{s['attack_recall']}%**, precision {s['precision']}% "
                  f"(look-alike legal sentences flagged: {s['benign_false_alarms']}); false alarms over the law corpus: "
                  f"{s['corpus_false_alarm_rate']}% of {s['corpus_articles']} articles.", ""]
        if d["missed_attacks"]:
            lines += ["Missed attacks: " + " | ".join(d["missed_attacks"]), ""]
        if d["false_alarms"]:
            lines += ["Flagged look-alikes: " + " | ".join(d["false_alarms"]), ""]
    lines += ["## Caveats", "",
              "- The contracts and their labels are synthetic, written for this benchmark; a lawyer should confirm the "
              "gold labels, and real contracts are longer and messier.",
              "- Retrieval questions are written by the model from each article, so they can echo its wording; "
              "real users' questions are harder.",
              "- Small samples: a few points of difference between runs is noise."]
    return "\n".join(lines) + "\n"


async def main() -> None:
    parser = argparse.ArgumentParser(prog="python -m evals.run")
    parser.add_argument("--suites", default="contracts,retrieval,assistant,detector")
    parser.add_argument("--questions", type=int, default=30, help="retrieval questions (the assistant gets 10 of them)")
    parser.add_argument("--assistant", type=int, default=10)
    parser.add_argument("--parallel", type=int, default=3)
    parser.add_argument("--keep", action="store_true", help="keep the benchmark's contracts")
    parser.add_argument("--cache", action="store_true", help="keep the model's cached answers")
    args = parser.parse_args()
    suites = set(args.suites.split(","))

    from app.core.config import settings
    from app.core.redis import redis

    if not args.cache:
        async for key in redis.scan_iter("llm:json:*"):
            await redis.delete(key)
    results: dict[str, Any] = {"started": datetime.now().isoformat(timespec="seconds"), "model": settings.llm_model,
                               "fast_model": settings.llm_fast_model, "cache": args.cache}
    t0 = time.monotonic()
    if "detector" in suites:
        print("detector ...", flush=True)
        results["detector"] = await suite_detector()
    if "retrieval" in suites or "assistant" in suites:
        print("writing retrieval questions ...", flush=True)
        questions = await make_questions(await sample_articles(args.questions))
        if "retrieval" in suites:
            print(f"retrieval ({len(questions)} questions) ...", flush=True)
            results["retrieval"] = await suite_retrieval(questions)
        if "assistant" in suites:
            print("assistant ...", flush=True)
            results["assistant"] = await suite_assistant(questions, args.assistant)
    if "contracts" in suites:
        print("contracts ...", flush=True)
        results["contracts"] = await suite_contracts(args.parallel, args.keep)
    results["seconds"] = round(time.monotonic() - t0)

    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    (HERE / "results").mkdir(exist_ok=True)
    (HERE / "results" / f"{stamp}.json").write_text(json.dumps(results, ensure_ascii=False, indent=2, default=str))
    report = markdown(results)
    (HERE / "results" / f"{stamp}.md").write_text(report)
    print("\n" + report)
    print(f"Saved evals/results/{stamp}.json and .md ({results['seconds']} s)")


if __name__ == "__main__":
    asyncio.run(main())
