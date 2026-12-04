"""Load the corpus into Postgres + pgvector and embed articles with Qwen text-embedding-v4.

Environment:
  DATABASE_URL        postgresql://user:pass@host:5432/db
  DASHSCOPE_API_KEY   Alibaba Cloud Model Studio key
  DASHSCOPE_BASE_URL  default https://dashscope-intl.aliyuncs.com/compatible-mode/v1 (Singapore);
                      mainland China: https://dashscope.aliyuncs.com/compatible-mode/v1
  EMBED_MODEL         default text-embedding-v4      EMBED_DIM  default 1024 (must match schema.sql)
"""
import hashlib
import json
import os
import time
from pathlib import Path

import psycopg
from psycopg.rows import dict_row
import requests
from psycopg.types.json import Jsonb

from . import db

SCHEMA = Path(__file__).resolve().parent.parent / "sql" / "schema.sql"
BASE_URL = os.environ.get("DASHSCOPE_BASE_URL", "https://dashscope-intl.aliyuncs.com/compatible-mode/v1")
MODEL = os.environ.get("EMBED_MODEL", "text-embedding-v4")
DIM = int(os.environ.get("EMBED_DIM", "1024"))
BATCH = 10            # text-embedding-v4 accepts at most 10 inputs per call
MAX_CHARS = 6000      # keeps each input well under the 8,192-token limit


def _conn() -> psycopg.Connection:
    url = os.environ.get("DATABASE_URL")
    if not url:
        raise SystemExit("set DATABASE_URL, e.g. postgresql://user:pass@localhost:5432/lawdb")
    return psycopg.connect(url)


def init():
    with _conn() as con:
        con.execute(SCHEMA.read_text())
    print("schema ready")


def load(log=print):
    """Copy documents and articles from the local SQLite corpus. Byte-identical PDFs load once."""
    lite = db.connect()
    docs = lite.execute("SELECT * FROM documents WHERE text_path IS NOT NULL AND needs_ocr = 0 ORDER BY id").fetchall()
    seen_sha, n_docs, n_arts = set(), 0, 0
    with _conn() as con, con.cursor() as cur:
        for d in docs:
            same = (d["sha256"], d["text_key"] if d["role"] == "jo_issue" else None)  # an issue can serve several laws
            if same in seen_sha:
                continue
            seen_sha.add(same)
            arts = lite.execute("SELECT * FROM articles WHERE document_id = ? ORDER BY seq", (d["id"],)).fetchall()
            if not arts:
                continue
            cur.execute("""
                INSERT INTO legal_documents (source_url, lang, text_key, title, doc_type, number, sign_date,
                    jo_number, jo_year, role, parent_key, text_quality, sha256)
                VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
                ON CONFLICT (source_url) DO UPDATE SET text_key = EXCLUDED.text_key, title = EXCLUDED.title,
                    role = EXCLUDED.role, parent_key = EXCLUDED.parent_key, text_quality = EXCLUDED.text_quality,
                    sha256 = EXCLUDED.sha256, updated_at = now()
                RETURNING id""",
                (d["url"], d["lang"], d["text_key"], d["title"], d["doc_type"], d["number"], d["sign_date"],
                 d["jo_number"], d["jo_year"], d["role"], d["parent_key"], d["text_quality"], d["sha256"]))
            doc_id = cur.fetchone()[0]
            for a in arts:
                body = a["text"]
                if not body:
                    continue
                cur.execute("""
                    INSERT INTO legal_articles (document_id, seq, text_key, text_title, lang, article_num, status,
                        heading_path, body, footnotes, page, quality, content_hash)
                    VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
                    ON CONFLICT (document_id, seq) DO UPDATE SET
                        text_key = EXCLUDED.text_key, text_title = EXCLUDED.text_title,
                        article_num = EXCLUDED.article_num, status = EXCLUDED.status,
                        heading_path = EXCLUDED.heading_path, body = EXCLUDED.body,
                        footnotes = EXCLUDED.footnotes, page = EXCLUDED.page, quality = EXCLUDED.quality,
                        content_hash = EXCLUDED.content_hash,
                        -- text changed: drop the stale vector so `embed` redoes it
                        embedding = CASE WHEN legal_articles.content_hash = EXCLUDED.content_hash
                                         THEN legal_articles.embedding END,
                        embedded_at = CASE WHEN legal_articles.content_hash = EXCLUDED.content_hash
                                           THEN legal_articles.embedded_at END""",
                    (doc_id, a["seq"], a["part_key"] or d["text_key"], a["part_title"] or d["title"], d["lang"],
                     a["num"], a["status"], a["heading_path"], body,
                     Jsonb(json.loads(a["footnotes"]) if a["footnotes"] else []), a["page"], d["text_quality"],
                     hashlib.sha256(body.encode()).hexdigest()))
                n_arts += 1
            n_docs += 1
            con.commit()
    log(f"loaded {n_docs} documents, {n_arts} articles")


def _embed_batch(session: requests.Session, texts: list[str]) -> list[list[float]]:
    for attempt in range(6):
        r = session.post(f"{BASE_URL}/embeddings", timeout=90, json={
            "model": MODEL, "input": texts, "dimensions": DIM, "encoding_format": "float"})
        if r.status_code == 200:
            data = sorted(r.json()["data"], key=lambda x: x["index"])
            return [x["embedding"] for x in data]
        if r.status_code in (429, 500, 502, 503, 504):
            time.sleep(2 ** attempt)
            continue
        raise RuntimeError(f"embedding API {r.status_code}: {r.text[:300]}")
    raise RuntimeError("embedding API kept failing (rate limit or server errors)")


def embed_input(row) -> str:
    """What gets embedded: where the article sits, then its text."""
    head = f"{row['text_title'] or row['text_key']}, article {row['article_num']}"
    if row["heading_path"]:
        head += f"\n{row['heading_path']}"
    return f"{head}\n{row['body']}"[:MAX_CHARS]


def embed(limit: int | None = None, log=print):
    key = os.environ.get("DASHSCOPE_API_KEY")
    if not key:
        raise SystemExit("set DASHSCOPE_API_KEY (Alibaba Cloud Model Studio)")
    session = requests.Session()
    session.headers["Authorization"] = f"Bearer {key}"
    done = 0
    with _conn() as con:
        con.row_factory = dict_row
        while limit is None or done < limit:
            rows = con.execute("""SELECT id, text_key, text_title, article_num, heading_path, body
                                  FROM legal_articles WHERE embedding IS NULL ORDER BY id LIMIT %s""",
                               (BATCH,)).fetchall()
            if not rows:
                break
            vectors = _embed_batch(session, [embed_input(r) for r in rows])
            with con.cursor() as cur:
                cur.executemany(
                    "UPDATE legal_articles SET embedding = %s::vector, embedding_model = %s, embedded_at = now() "
                    "WHERE id = %s",
                    [(json.dumps(v), f"{MODEL}/{DIM}", r["id"]) for r, v in zip(rows, vectors)])
            con.commit()
            done += len(rows)
            if done % 200 == 0:
                log(f"embedded {done}")
    log(f"embedded {done} articles")


def load_rules(rules: list[dict], log=print):
    cols = ["rule_id", "area", "title", "applies_to", "requirement", "check_hint", "sanction", "severity",
            "basis", "in_force_from", "in_force_to", "review_status", "notes"]
    with _conn() as con, con.cursor() as cur:
        for r in rules:
            vals = [Jsonb(r[c]) if c in ("applies_to", "basis") else r.get(c) for c in cols]
            cur.execute(f"INSERT INTO contract_rules ({','.join(cols)}) VALUES ({','.join(['%s'] * len(cols))}) "
                        f"ON CONFLICT (rule_id) DO UPDATE SET "
                        + ",".join(f"{c} = EXCLUDED.{c}" for c in cols[1:]) + ", updated_at = now()", vals)
    log(f"loaded {len(rules)} rules")
