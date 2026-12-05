"""Load the Algerian law corpus and the Algerian seed policies, then embed the articles.

    PYTHONPATH=src uv run python -m app.modules.legal.seed                    # load, then embed everything not embedded yet
    PYTHONPATH=src uv run python -m app.modules.legal.seed --embed-limit 20   # embed at most 20 new articles (cost test)
    PYTHONPATH=src uv run python -m app.modules.legal.seed --no-embed         # load only (search falls back to full text)

Inputs: seed/legal/legal_articles.jsonl.gz and seed/legal/policies.json, both written by
tools/lawscraper (`python -m lawscraper export-derham apps/server/seed/legal`).

Vectors are also kept in seed/legal/cache/embeddings.sqlite, keyed by the article's content hash and the
model: re-seeding a fresh database (`make reset`) costs no API calls for articles embedded before.
"""

import argparse
import asyncio
import gzip
import json
from urllib.parse import urlparse
import sqlite3
import struct
import time
from pathlib import Path

from app.core.config import settings
from app.core.database import engine
from app.core.embeddings import EmbeddingError, embed_counted, embeddings_configured, to_pgvector
from app.modules.legal.repository import LegalRepository
from app.core.untrusted import clean, scan

SEED_DIR = Path(__file__).resolve().parents[4] / "seed" / "legal"
SEED_POLICY_AUTHOR = "Derham legal library"
MAX_INPUT_CHARS = 6000  # keeps each input well inside the model's context window


def embed_input(law_name: str, article_num: str, heading_path: str, body: str) -> str:
    """What gets embedded: where the article sits, then its text."""
    head = f"{law_name}, art. {article_num}" + (f"\n{heading_path}" if heading_path else "")
    return f"{head}\n{body}"[:MAX_INPUT_CHARS]


class VectorCache:
    """content_hash + model -> vector (float16), so the same text is never paid for twice."""

    def __init__(self, path: Path):
        path.parent.mkdir(parents=True, exist_ok=True)
        self.db = sqlite3.connect(path)
        self.db.execute("CREATE TABLE IF NOT EXISTS vectors (content_hash TEXT, model TEXT, dim INT, vec BLOB, "
                        "PRIMARY KEY (content_hash, model, dim))")

    def get(self, content_hash: str) -> list[float] | None:
        row = self.db.execute("SELECT vec FROM vectors WHERE content_hash=? AND model=? AND dim=?",
                              (content_hash, settings.embed_model, settings.embed_dim)).fetchone()
        return list(struct.unpack(f"<{settings.embed_dim}e", row[0])) if row else None

    def put(self, content_hash: str, vector: list[float]) -> None:
        self.db.execute("INSERT OR REPLACE INTO vectors VALUES (?,?,?,?)",
                        (content_hash, settings.embed_model, settings.embed_dim,
                         struct.pack(f"<{settings.embed_dim}e", *vector)))
        self.db.commit()


# RAG poisoning: only the official publishers' texts enter the corpus the assistant and the checks cite.
OFFICIAL_HOSTS = {"droit.mjustice.gov.dz", "www.joradp.dz", "joradp.dz"}


def admit(row: dict) -> str | None:
    """Why an article from the export is refused, or None: it must come from an official publisher, over https, and
    carry no instructions aimed at an AI. Its text is cleaned of invisible characters."""
    url = urlparse(row.get("source_url") or "")
    if url.scheme != "https" or url.hostname not in OFFICIAL_HOSTS:
        return f"source {url.hostname or 'missing'} is not an official publisher"
    if signals := [s for s in scan(row.get("body") or "") if s.kind != "invisible_characters"]:
        return f"text aimed at an AI ({signals[0].kind})"
    row["body"] = clean(row.get("body") or "")
    return None


async def load_articles() -> int:
    path = SEED_DIR / "legal_articles.jsonl.gz"
    refs: list[str] = []
    started = time.monotonic()
    batch: list[dict] = []
    refused: list[str] = []

    async def flush() -> None:
        async with engine.begin() as conn:
            repo = LegalRepository(conn)
            for row in batch:
                await repo.upsert_article(row)
        batch.clear()

    with gzip.open(path, "rt", encoding="utf-8") as f:
        for line in f:
            row = json.loads(line)
            if reason := admit(row):
                refused.append(f"{row.get('ref')}: {reason}")
                continue
            refs.append(row["ref"])
            batch.append(row)
            if len(batch) == 1000:
                await flush()
                print(f"  articles: {len(refs)} loaded", flush=True)
    await flush()
    async with engine.begin() as conn:
        removed = await LegalRepository(conn).delete_articles_except(refs)
    print(f"articles: {len(refs)} loaded in {time.monotonic() - started:.0f}s"
          + (f", {removed} no longer in the export removed" if removed else ""), flush=True)
    if refused:
        print(f"articles: {len(refused)} refused (not loaded):", *refused[:20], sep="\n  ", flush=True)
    return len(refs)


async def load_policies() -> int:
    policies = json.loads((SEED_DIR / "policies.json").read_text())
    async with engine.begin() as conn:
        repo = LegalRepository(conn)
        for p in policies:
            await repo.upsert_seed_policy(p, SEED_POLICY_AUTHOR)
    print(f"policies: {len(policies)} Algerian seed policies, {sum(len(p['clauses']) for p in policies)} rules",
          flush=True)
    return len(policies)


async def embed_articles(limit: int | None, batch_size: int) -> None:
    if not embeddings_configured():
        print("embeddings: skipped (set EMBED_BASE_URL, EMBED_API_KEY and EMBED_MODEL); search uses full text only")
        return
    cache = VectorCache(SEED_DIR / "cache" / "embeddings.sqlite")
    async with engine.connect() as conn:
        stats = await LegalRepository(conn).stats()
    total_left = (stats.embeddable - stats.embedded) if stats else 0  # abrogated articles are never embedded
    print(f"embeddings: {settings.embed_model} ({settings.embed_dim} dims), {total_left} articles to do"
          + (f", at most {limit} new API embeddings this run" if limit is not None else ""), flush=True)
    paid = cached = tokens = 0
    started = time.monotonic()
    while True:
        async with engine.connect() as conn:
            rows = await LegalRepository(conn).to_embed(settings.embed_model, batch_size)
        if not rows:
            break
        hits = {r.id: cache.get(r.content_hash) for r in rows}
        ready = [(r, hits[r.id]) for r in rows if hits[r.id] is not None]  # cached: free
        todo = [r for r in rows if hits[r.id] is None]
        if limit is not None:
            todo = todo[: max(0, limit - paid)]
        if not ready and not todo:
            break  # the API budget of this run is spent
        cached += len(ready)
        if todo:
            try:
                vectors, used = await embed_counted(
                    [embed_input(r.law_name, r.article_num, r.heading_path, r.body) for r in todo], "passage")
            except EmbeddingError as exc:
                print(f"embeddings: stopped, {exc}")
                break
            for r, v in zip(todo, vectors):
                cache.put(r.content_hash, v)
            ready += list(zip(todo, vectors))
            paid += len(todo)
            tokens += used
        async with engine.begin() as conn:
            repo = LegalRepository(conn)
            for r, v in ready:
                await repo.set_embedding(r.id, to_pgvector(v), settings.embed_model)
        elapsed = time.monotonic() - started
        print(f"  [{paid + cached}/{total_left}] {elapsed / 60:4.1f} min | {paid} via API ({tokens} tokens, "
              f"{tokens / paid if paid else 0:.0f}/article) | {cached} from cache", flush=True)
    print(f"embeddings: {paid} new via API ({tokens} tokens), {cached} from cache, "
          f"{time.monotonic() - started:.0f}s", flush=True)


async def main() -> None:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--no-embed", action="store_true", help="load only")
    p.add_argument("--embed-limit", type=int, help="embed at most N new articles through the API")
    p.add_argument("--batch", type=int, default=25, help="articles per embedding request (default 25)")
    args = p.parse_args()
    await load_articles()
    await load_policies()
    if not args.no_embed:
        await embed_articles(args.embed_limit, args.batch)
    await engine.dispose()


if __name__ == "__main__":
    asyncio.run(main())
