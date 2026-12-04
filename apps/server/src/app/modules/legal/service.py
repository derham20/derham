"""Search the Algerian law corpus: by meaning (pgvector) and by exact legal terms (full text), fused by rank."""

import logging
import re
from dataclasses import dataclass, field
from datetime import date

from app.core.config import settings
from app.core.database import engine
from app.core.embeddings import EmbeddingError, embed, embeddings_configured, to_pgvector
from app.modules.legal.repository import LegalRepository

log = logging.getLogger(__name__)

RRF_K = 60  # reciprocal rank fusion: score = sum(1 / (RRF_K + rank)) over the two result lists
CANDIDATES = 30  # per list, before fusion


@dataclass
class LegalHit:
    ref: str
    text_key: str
    law_name: str
    law_title: str
    lang: str
    article_num: str
    status: str
    heading_path: str
    body: str
    quality: str
    source_url: str
    page: int | None
    score: float = 0.0
    sign_date: date | None = None

    @property
    def year(self) -> str:
        return str(self.sign_date.year) if self.sign_date else ""

    @property
    def citation(self) -> str:
        return f"{self.law_name}, art. {self.article_num}"

    def excerpt(self, chars: int = 600) -> str:
        return self.body if len(self.body) <= chars else self.body[:chars].rsplit(" ", 1)[0] + " …"


@dataclass
class SearchResult:
    hits: list[LegalHit]
    # "hybrid" when vectors were used, "text" when only full-text search ran (no embeddings, or the service failed)
    mode: str
    warnings: list[str] = field(default_factory=list)


def _hit(row, score: float = 0.0) -> LegalHit:
    return LegalHit(ref=row.ref, text_key=row.text_key, law_name=row.law_name, law_title=row.law_title,
                    lang=row.lang, article_num=row.article_num, status=row.status, heading_path=row.heading_path,
                    body=row.body, quality=row.quality, source_url=row.source_url, page=row.page, score=score,
                    sign_date=row.sign_date)


class LegalSearch:
    def __init__(self, repo: LegalRepository):
        self.repo = repo

    async def search(self, query: str, *, limit: int = 8, text_keys: list[str] | None = None,
                     text_query: str | None = None) -> SearchResult:
        """`query` is embedded as a question; `text_query` (default: `query`) feeds the full-text search, so a
        caller can pass French legal terms there while asking in English."""
        warnings: list[str] = []
        ranked: dict[str, tuple[float, object]] = {}
        vector_rows = []
        if embeddings_configured():
            try:
                vector = to_pgvector((await embed([query], "query"))[0])
                vector_rows = await self.repo.search_by_vector(vector, text_keys, CANDIDATES)
            except EmbeddingError as exc:
                log.warning("legal search falls back to full text: %s", exc)
                warnings.append(str(exc))
        text_rows = await self.repo.search_by_text(text_query or query, text_keys, CANDIDATES)
        for rows in (vector_rows, text_rows):
            for rank, row in enumerate(rows, start=1):
                score, _ = ranked.get(row.ref, (0.0, row))
                ranked[row.ref] = (score + 1.0 / (RRF_K + rank), row)
        # the same article often exists twice (base text and consolidated code): keep its best-ranked copy
        best: dict[tuple[str, str, str], LegalHit] = {}
        for score, row in sorted(ranked.values(), key=lambda x: -x[0]):
            key = (row.text_key, row.article_num, row.lang)
            if key not in best:
                best[key] = _hit(row, score)
        hits = list(best.values())[:limit]
        return SearchResult(hits=hits, mode="hybrid" if vector_rows else "text", warnings=warnings)

    async def article(self, text_key: str, article_num: str, lang: str | None = None) -> LegalHit | None:
        """One article by citation: the consolidated version first, then French."""
        rows = await self.repo.by_citation(text_key, article_num)
        if lang:
            rows = [r for r in rows if r.lang == lang] or rows
        return _hit(rows[0]) if rows else None

    async def resolve_law(self, name: str) -> str | None:
        """'Civil Code', '75-58', 'Law 90-11' or 'ordonnance:75-58' -> the text_key with the most articles."""
        laws = await self.repo.laws()  # ordered by size: the first match is the main text
        wanted = name.strip().lower()
        if any(law.text_key == wanted for law in laws):
            return wanted
        if m := re.search(r"[0-9]{2}-[0-9]{1,4}", wanted):
            for law in laws:
                if law.text_key.endswith(":" + m.group()):
                    return law.text_key
        for law in laws:
            short = law.law_name.lower().split(" (")[0]
            if wanted and (wanted in law.law_name.lower() or short in wanted):
                return law.text_key
        return None

    async def stats(self) -> dict[str, int | str]:
        s = await self.repo.stats()
        return {"articles": s.articles if s else 0, "embedded": s.embedded if s else 0, "laws": s.laws if s else 0,
                "embed_model": settings.embed_model}


async def search_law(query: str, *, limit: int = 8, laws: list[str] | None = None) -> list[LegalHit]:
    """Algerian law relevant to `query` (any language), best first. For the compliance pipeline and the chat.

    `laws` narrows to text_keys such as ["ordonnance:75-58", "loi:90-11"]. Each hit carries `citation`
    ("Civil Code (Ord. 75-58), art. 106"), `body`, `law_title` and `source_url` (the official PDF; `page` when
    known). Never raises on an embedding outage: it falls back to full-text search."""
    async with engine.connect() as conn:
        return (await LegalSearch(LegalRepository(conn)).search(query, limit=limit, text_keys=laws)).hits
