"""Algerian law corpus pipeline.

  python -m lawscraper crawl                      # catalog every PDF listed on the portal (AR + FR)
  python -m lawscraper download [filters]         # fetch PDFs (resumable, 10 s crawl delay)
  python -m lawscraper jo                         # Journal officiel issues for texts the portal lacks
  python -m lawscraper extract  [filters]         # PDF -> normalized text (data/text/)
  python -m lawscraper ocr      [filters]         # OCR scans / unreadable Arabic fonts (tesseract)
  python -m lawscraper parse    [filters]         # text -> articles table
  python -m lawscraper stats
  python -m lawscraper coverage                   # which contract-relevant texts the portal has
  python -m lawscraper export out.jsonl [filters] # one JSON line per article, for embedding / RAG
  python -m lawscraper pg-init | pg-load | embed  # Postgres + pgvector, Qwen embeddings (see lawscraper/pg.py)
  python -m lawscraper rules-check | rules-load   # validate rule citations against the corpus, load rules

filters: --lang ar|fr   --key ordonnance:75-58   --match REGEX (on title or url)   --limit N
"""
import argparse
import hashlib
import json
import re
import sys
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import unquote, urlsplit

from . import catalog, db
from .articles import keep_own_text, parse_articles
from .config import RAW, SEEDS, TEXT
from .extract import extract_pdf
from .net import IncompleteDownload, PoliteClient

ROLE_RANK = {"base": 0, "consolidated": 1, "amends": 2, "implements": 3, "corrigendum": 4,
             "related": 5, "standalone": 6}


def now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def log(*a):
    print(*a, flush=True)


def select(con, args, where: str):
    sql, params = f"SELECT * FROM documents WHERE {where}", []
    if args.lang:
        sql += " AND lang = ?"; params.append(args.lang)
    if args.key:
        sql += " AND (text_key = ? OR parent_key = ?)"; params += [args.key, args.key]
    rows = con.execute(sql + " ORDER BY id", params).fetchall()
    if args.match:
        rx = re.compile(args.match, re.I)
        rows = [r for r in rows if rx.search(r["title"] or "") or rx.search(unquote(r["url"]))]
    return rows[: args.limit] if args.limit else rows


def cmd_crawl(args):
    con, client = db.connect(), PoliteClient()
    best: dict[str, dict] = {}
    for lang, seed in SEEDS.items():
        if args.lang and lang != args.lang:
            continue
        home = client.get_html(seed)
        pages = catalog.menu_pages(home, seed, lang)
        log(f"[{lang}] {len(pages)} content pages linked from the menu")
        for url, title in pages:
            try:
                page_html = client.get_html(url)
            except Exception as e:  # one broken page should not stop the crawl
                log(f"  ! {url}: {e}")
                continue
            entries = catalog.entries_from_page(page_html, url, lang)
            con.execute("INSERT OR REPLACE INTO pages VALUES (?,?,?,?)", (url, lang, title, now()))
            log(f"  {len(entries):4d} pdf  {title[:70]}")
            for e in entries:
                old = best.get(e["url"])
                if old is None or ROLE_RANK[e["role"]] < ROLE_RANK[old["role"]]:
                    best[e["url"]] = e
            con.commit()
    from .registry import KEY_FIXES
    for e in best.values():
        if e["url"] in KEY_FIXES:
            key = KEY_FIXES[e["url"]]
            e.update(text_key=key, doc_type=key.split(":")[0], number=key.split(":")[1])
        db.upsert_document(con, e)
    con.commit()
    log(f"catalog: {len(best)} distinct PDFs")


def local_path(url: str, lang: str) -> Path:
    name = unquote(urlsplit(url).path).rsplit("/", 1)[-1]
    name = re.sub(r"[^\w.\-]+", "_", name)
    return RAW / lang / name


def priority(r, contract_keys: set) -> tuple:
    """Lower sorts first: contract-law families, then decrees, then case law, then the rest."""
    page = (r["source_page_title"] or "").lower()
    in_family = r["text_key"] in contract_keys or r["parent_key"] in contract_keys
    if in_family and r["role"] in ("base", "consolidated", "amends", "corrigendum"):
        tier = 0
    elif in_family:
        tier = 1
    elif "cour suprême" in page or "المحكمة العليا" in page:
        tier = 2
    elif "commerce" in page or "التجارة" in page or "données" in page:
        tier = 3
    else:
        tier = 4
    role_rank = ROLE_RANK.get(r["role"], 9)
    return (tier, r["parent_key"] or r["text_key"] or "", role_rank, r["lang"] != "fr", r["id"])


def cmd_download(args):
    import time
    from .registry import CONTRACT_TEXTS
    con, client = db.connect(), PoliteClient()
    rows = select(con, args, "local_path IS NULL" if not args.force else "1=1")
    keys = {k for k, _, _ in CONTRACT_TEXTS}
    rows = sorted(rows, key=lambda r: priority(r, keys))
    deadline = time.monotonic() + args.minutes * 60 if args.minutes else None
    t0, done, failed, kb = time.monotonic(), 0, 0, 0
    tiers = ["contract law", "contract decrees", "case law", "business texts", "other"]
    log(f"{len(rows)} queued" + (f", stopping new downloads after {args.minutes} min" if deadline else ""))
    for i, r in enumerate(rows, 1):
        if deadline and time.monotonic() > deadline:
            log(f"TIME LIMIT reached: {done} downloaded, {len(rows) - i + 1} left for a later run")
            break
        dest = local_path(r["url"], r["lang"])
        tier = tiers[priority(r, keys)[0]]
        try:
            size, sha = client.download(r["url"], dest)
            con.execute("UPDATE documents SET local_path=?, bytes=?, sha256=?, downloaded_at=?, "
                        "download_error=NULL WHERE id=?", (str(dest), size, sha, now(), r["id"]))
            done, kb = done + 1, kb + size // 1024
            status = f"ok {size // 1024:6d} KB"
        except Exception as e:
            con.execute("UPDATE documents SET download_error=? WHERE id=?", (str(e)[:300], r["id"]))
            failed += 1
            status = f"FAIL ({str(e)[:60]})"
        con.commit()
        mins = (time.monotonic() - t0) / 60
        rate = done / mins if mins else 0
        log(f"[{i}/{len(rows)}] {mins:5.1f} min | {rate:4.1f}/min | {tier:16s} | {r['lang']} {status}  {dest.name}")
    log(f"DONE: {done} downloaded ({kb // 1024} MB), {failed} failed, {(time.monotonic() - t0) / 60:.1f} min")


def cmd_jo(args):
    """Download the Journal officiel issues (FR + AR) holding texts the portal lacks."""
    from . import jo
    from .registry import JORADP_ISSUES
    con, client = db.connect(), PoliteClient(delay=jo.JO_DELAY)
    items = [(k, y, n, lang) for k, (y, n) in JORADP_ISSUES.items() for lang in ("fr", "ar")
             if not args.lang or lang == args.lang]
    shared = {(y, n) for y, n in JORADP_ISSUES.values() if list(JORADP_ISSUES.values()).count((y, n)) > 1}
    for i, (key, year, num, lang) in enumerate(items, 1):
        url = jo.issue_url(lang, year, num)
        if (year, num) in shared:  # one row per law; the fragment is never sent to the server
            url += f"#{key}"
        db.upsert_document(con, {"url": url, "lang": lang, "title": f"Journal officiel n° {num}/{year} ({key})",
                                 "text_key": key, "role": "jo_issue", "jo_number": num, "jo_year": year,
                                 "source_page": "https://www.joradp.dz", "source_page_title": "JORADP"})
        row = con.execute("SELECT id, local_path FROM documents WHERE url=?", (url,)).fetchone()
        if row["local_path"] and not args.force:
            log(f"[{i}/{len(items)}] have {lang} {key}")
            continue
        dest = RAW / "jo" / lang / url.split("#")[0].rsplit("/", 1)[-1]
        try:
            if dest.exists() and not args.force:  # same issue already fetched for another law
                size, sha = dest.stat().st_size, hashlib.sha256(dest.read_bytes()).hexdigest()
            else:
                size, sha = client.download(url, dest)
            con.execute("UPDATE documents SET local_path=?, bytes=?, sha256=?, downloaded_at=?, download_error=NULL "
                        "WHERE id=?", (str(dest), size, sha, now(), row["id"]))
            log(f"[{i}/{len(items)}] ok {size // 1024:6d} KB  {lang} {key}  JO {num}/{year}")
        except Exception as e:
            con.execute("UPDATE documents SET download_error=? WHERE id=?", (str(e)[:300], row["id"]))
            log(f"[{i}/{len(items)}] FAIL {lang} {key}: {e}")
        con.commit()
    log("DONE jo")


def cmd_extract(args):
    con = db.connect()
    rows = select(con, args, "local_path IS NOT NULL" + ("" if args.force else " AND extracted_at IS NULL"))
    for r in rows:
        try:
            res = extract_pdf(r["local_path"], r["lang"])
        except Exception as e:
            log(f"FAIL {r['local_path']}: {e}")
            continue
        out = TEXT / r["lang"] / (Path(r["local_path"]).stem + ".json")
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(json.dumps({"url": r["url"], "title": r["title"], **res}, ensure_ascii=False))
        con.execute("UPDATE documents SET pages=?, chars=?, needs_ocr=?, text_path=?, text_quality=?, "
                    "extracted_at=? WHERE id=?",
                    (res["n_pages"], res["chars"], int(res["needs_ocr"]), str(out), res["quality"], now(), r["id"]))
        log(f"{res['quality']:18s} {res['n_pages']:4d} p  {Path(r['local_path']).name}")
    con.commit()


def cmd_ocr(args):
    """OCR documents whose PDF has no usable text (scans, unmapped Arabic fonts), most useful first."""
    import time
    from .ocr import ocr_pdf
    from .registry import CONTRACT_TEXTS
    con = db.connect()
    rows = select(con, args, "local_path IS NOT NULL AND needs_ocr = 1")
    keys = {k for k, _, _ in CONTRACT_TEXTS}
    rows = sorted(rows, key=lambda r: (r["role"] != "jo_issue", priority(r, keys)))
    total_pages = sum(r["pages"] or 0 for r in rows)
    log(f"{len(rows)} documents, {total_pages} pages to OCR")
    t0, done_pages = time.monotonic(), 0
    for i, r in enumerate(rows, 1):
        t = time.monotonic()
        try:
            pages = ocr_pdf(r["local_path"], r["lang"])
        except Exception as e:
            log(f"[{i}/{len(rows)}] FAIL {r['local_path']}: {e}")
            continue
        out = TEXT / r["lang"] / (Path(r["local_path"]).stem + ".json")
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(json.dumps({"url": r["url"], "title": r["title"], "pages": pages, "quality": "ocr"},
                                  ensure_ascii=False))
        con.execute("UPDATE documents SET needs_ocr=0, text_quality='ocr', text_path=?, extracted_at=? WHERE id=?",
                    (str(out), now(), r["id"]))
        con.commit()
        done_pages += len(pages)
        mins = (time.monotonic() - t0) / 60
        log(f"[{i}/{len(rows)}] {mins:5.1f} min | {done_pages}/{total_pages} pages | {r['lang']} "
            f"{len(pages):3d} p in {time.monotonic() - t:4.0f}s  {Path(r['local_path']).name}")
    log("DONE ocr")


def cmd_parse(args):
    con = db.connect()
    rows = select(con, args, "text_path IS NOT NULL AND needs_ocr = 0")
    for r in rows:
        data = json.loads(Path(r["text_path"]).read_text())
        pages = data["pages"]
        if r["role"] == "jo_issue":  # a whole Journal officiel issue: keep only the wanted text
            from .jo import slice_text
            pages = slice_text(pages, r["text_key"], r["lang"])
            if not pages:
                log(f"    0 articles  [{r['lang']}] {r['text_key']} not found in {Path(r['local_path']).name}")
                continue
        arts = parse_articles(pages, r["lang"])
        dropped = 0
        if r["role"] not in ("consolidated", "jo_issue"):
            arts, dropped = keep_own_text(arts, r["text_key"])
        first_ok = ("1", "1er", "2") if r["lang"] == "fr" else ("1", "1er")
        if r["role"] == "jo_issue" and (len(arts) < 3 or arts[0]["num"] not in first_ok):
            # a slice that does not start at article 1 is the wrong text or a mangled one: keep nothing
            # (French "2" is accepted: OCR sometimes misses "Article 1er" under the title; the Arabic
            # two-column OCR is too unreliable to find where such a slice ends)
            log(f"    0 articles  [{r['lang']}] {r['text_key']}: slice rejected (starts at "
                f"{arts[0]['num'] if arts else '-'}) in {Path(r['local_path']).name}")
            arts = []
        con.execute("DELETE FROM articles WHERE document_id=?", (r["id"],))
        con.executemany(
            "INSERT INTO articles (document_id, seq, num, marker, status, heading_path, text, footnotes, page, "
            "part_title, part_key) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
            [(r["id"], a["seq"], a["num"], a["marker"], a["status"], a["heading_path"], a["text"],
              json.dumps(a["footnotes"], ensure_ascii=False) if a["footnotes"] else None, a["page"],
              a["part_title"], a["part_key"])
             for a in arts])
        log(f"{len(arts):5d} articles  [{r['lang']}] {(r['title'] or '')[:80]}"
            + (f"  (dropped {dropped} from neighbouring texts)" if dropped else ""))
    con.commit()


def cmd_stats(args):
    con = db.connect()
    q = lambda s: con.execute(s).fetchall()
    log("documents by lang/role:")
    for row in q("SELECT lang, role, COUNT(*) n FROM documents GROUP BY 1,2 ORDER BY 1,3 DESC"):
        log(f"  {row['lang']}  {row['role'] or '-':13s} {row['n']}")
    for label, sql in [
        ("downloaded", "SELECT COUNT(*) FROM documents WHERE local_path IS NOT NULL"),
        ("download errors", "SELECT COUNT(*) FROM documents WHERE download_error IS NOT NULL"),
        ("extracted", "SELECT COUNT(*) FROM documents WHERE extracted_at IS NOT NULL"),
        ("scanned (need OCR)", "SELECT COUNT(*) FROM documents WHERE needs_ocr = 1"),
        ("articles", "SELECT COUNT(*) FROM articles"),
        ("texts with both AR and FR", "SELECT COUNT(*) FROM (SELECT text_key FROM documents WHERE text_key "
                                       "IS NOT NULL GROUP BY text_key HAVING COUNT(DISTINCT lang) = 2)"),
    ]:
        log(f"{label:28s} {con.execute(sql).fetchone()[0]}")


def cmd_coverage(args):
    from .registry import CONTRACT_TEXTS
    con = db.connect()
    missing = []
    for key, area, subject in CONTRACT_TEXTS:
        rows = con.execute("SELECT lang, role FROM documents WHERE text_key = ?", (key,)).fetchall()
        linked = con.execute("SELECT COUNT(*) FROM documents WHERE parent_key = ?", (key,)).fetchone()[0]
        langs = "".join(sorted({r["lang"] for r in rows})) or "--"
        mark = "ok " if rows else "MISSING"
        log(f"{mark:8s} {langs:5s} {key:26s} {area:12s} {subject}" + (f"  (+{linked} linked texts)" if linked else ""))
        if not rows:
            missing.append(key)
    log(f"\n{len(CONTRACT_TEXTS) - len(missing)}/{len(CONTRACT_TEXTS)} on the portal; "
        f"fetch from JORADP: {', '.join(missing) or 'none'}")


def cmd_export(args):
    con = db.connect()
    docs = {r["id"]: r for r in select(con, args, "1=1")}
    n = 0
    first_by_sha = {}  # a Journal officiel issue can serve several laws: one copy per law
    same_pdf = lambda d: (d["sha256"], d["text_key"] if d["role"] == "jo_issue" else None)
    for d in sorted(docs.values(), key=lambda d: d["id"]):
        first_by_sha.setdefault(same_pdf(d), d["id"])
    with open(args.out, "w") as f:
        for a in con.execute("SELECT * FROM articles ORDER BY document_id, seq"):
            d = docs.get(a["document_id"])
            if not d or first_by_sha.get(same_pdf(d)) != d["id"]:
                continue  # not selected, or a byte-identical copy of a PDF already exported
            f.write(json.dumps({
                "id": f"{a['part_key'] or d['text_key'] or d['id']}:{d['lang']}:{a['seq']}", "lang": d["lang"],
                "text_key": a["part_key"] or d["text_key"], "doc_title": a["part_title"] or d["title"],
                "doc_role": "embedded" if a["part_key"] else d["role"], "pdf_text_key": d["text_key"],
                "parent_key": d["parent_key"], "sign_date": d["sign_date"],
                "jo": f"{d['jo_number']}/{d['jo_year']}" if d["jo_number"] else None,
                "article": a["num"], "status": a["status"], "heading_path": a["heading_path"],
                "text": a["text"], "footnotes": json.loads(a["footnotes"]) if a["footnotes"] else [],
                "source_url": d["url"], "page": a["page"],
            }, ensure_ascii=False) + "\n")
            n += 1
    log(f"wrote {n} articles to {args.out}")


RULE_FIELDS = {"rule_id", "area", "title", "applies_to", "requirement", "check_hint", "sanction", "severity",
               "basis", "in_force_from", "in_force_to", "review_status", "notes"}
SANCTIONS = {"nullite_absolue", "nullite_relative", "clause_nulle", "inopposabilite", "requalification",
             "preuve_impossible", "sanction_administrative", "sanction_penale", "obligation", "information"}
SEVERITIES = {"blocking", "major", "minor", "info"}


def find_article(con, text_key: str, num: str):
    """The cited article, preferring the consolidated French text, then any French, then Arabic."""
    return con.execute("""
        SELECT a.text, a.status, d.lang, d.role, d.url FROM articles a JOIN documents d ON d.id = a.document_id
        WHERE COALESCE(a.part_key, d.text_key) = ? AND a.num = ?
        ORDER BY (d.role = 'consolidated') DESC, (d.lang = 'fr') DESC, (d.role = 'jo_issue') DESC, d.id
        LIMIT 1""", (text_key, num)).fetchone()


def read_rules(path: str | None) -> list[dict]:
    """A rules file, or every *.json in a rules folder (default: rules/)."""
    p = Path(path or "rules")
    files = sorted(p.glob("*.json")) if p.is_dir() else [p]
    return [r for f in files for r in json.loads(f.read_text())]


def cmd_rules_check(args):
    """Validate the rules file: schema, unique ids, and that every cited article is in the corpus."""
    rules = read_rules(args.out)
    con, errors, ids = db.connect(), 0, set()
    for r in rules:
        problems = []
        missing = RULE_FIELDS - {"in_force_to", "notes", "check_hint"} - set(r)
        if missing:
            problems.append(f"missing fields {sorted(missing)}")
        if r.get("rule_id") in ids:
            problems.append("duplicate rule_id")
        ids.add(r.get("rule_id"))
        if r.get("sanction") not in SANCTIONS:
            problems.append(f"sanction {r.get('sanction')!r} not in {sorted(SANCTIONS)}")
        if r.get("severity") not in SEVERITIES:
            problems.append(f"severity {r.get('severity')!r}")
        cites = []
        for b in r.get("basis", []):
            a = find_article(con, b["text_key"], b["article"])
            if not a:
                problems.append(f"cited article not in corpus: {b['text_key']} art. {b['article']}")
            else:
                cites.append(f"      {b['text_key']} art. {b['article']} [{a['lang']}/{a['role']}/{a['status']}]: "
                             f"{a['text'][:args.limit or 160]}")
        errors += bool(problems)
        log(f"{'FAIL' if problems else 'ok  '} {r.get('rule_id')}  ({r.get('severity')}, {r.get('sanction')})")
        for p in problems:
            log(f"      ! {p}")
        if args.match:  # --match shows the cited text, for review
            for c in cites:
                log(c)
    log(f"\n{len(rules)} rules, {errors} with problems")
    if errors:
        sys.exit(1)


def cmd_pg_init(args):
    from . import pg
    pg.init()


def cmd_pg_load(args):
    from . import pg
    pg.load(log)


def cmd_embed(args):
    from . import pg
    pg.embed(args.limit, log)


def cmd_rules_load(args):
    from . import pg
    pg.load_rules(read_rules(args.out), log)


def cmd_export_derham(args):
    """Seed files for derham's backend: articles + Algerian seed policies built from rules/."""
    from .derham_export import export
    export(Path(args.out), Path(__file__).resolve().parent.parent / "rules", log)


def main(argv=None):
    p = argparse.ArgumentParser(prog="lawscraper", description=__doc__,
                                formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="cmd", required=True)
    for name in ("crawl", "download", "jo", "extract", "ocr", "parse", "stats", "coverage", "export",
                 "pg-init", "pg-load", "embed", "rules-load", "rules-check", "export-derham"):
        sp = sub.add_parser(name)
        if name in ("export", "export-derham"):
            sp.add_argument("out")
        if name in ("rules-load", "rules-check"):
            sp.add_argument("out", nargs="?", help="rules file or folder (default rules/)")
        sp.add_argument("--lang", choices=["ar", "fr"])
        sp.add_argument("--key")
        sp.add_argument("--match")
        sp.add_argument("--limit", type=int)
        sp.add_argument("--force", action="store_true")
        if name == "download":
            sp.add_argument("--minutes", type=float, help="stop starting new downloads after N minutes")
    args = p.parse_args(argv)
    globals()[f"cmd_{args.cmd.replace('-', '_')}"](args)


if __name__ == "__main__":
    sys.exit(main())
