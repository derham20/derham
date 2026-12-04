import datetime
import json
from typing import Any
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncConnection

from app.generated.db import legal
from app.generated.db.policies import AsyncQuerier as PolicyQuerier
from app.generated.db.policies import UpsertSeedPolicyParams


class LegalRepository:
    def __init__(self, conn: AsyncConnection):
        self.q = legal.AsyncQuerier(conn)
        self.policies = PolicyQuerier(conn)

    async def upsert_article(self, row: dict[str, Any]) -> None:
        sign_date = datetime.date.fromisoformat(row["sign_date"]) if row.get("sign_date") else None
        await self.q.upsert_legal_article(legal.UpsertLegalArticleParams(
            ref=row["ref"], text_key=row["text_key"], law_name=row["law_name"], law_title=row["law_title"],
            lang=row["lang"], doc_role=row["doc_role"], sign_date=sign_date, article_num=row["article_num"],
            status=row["status"], heading_path=row["heading_path"], body=row["body"], quality=row["quality"],
            source_url=row["source_url"], page=row.get("page"), priority=row["priority"],
            content_hash=row["content_hash"],
        ))

    async def delete_articles_except(self, refs: list[str]) -> int:
        return await self.q.delete_legal_articles_except(refs=refs)

    async def to_embed(self, model: str, limit: int) -> list[legal.ListLegalArticlesToEmbedRow]:
        return [r async for r in self.q.list_legal_articles_to_embed(model=model, max_rows=limit)]

    async def set_embedding(self, article_id: int, vector: str, model: str) -> None:
        await self.q.set_legal_article_embedding(embedding=vector, model=model, id=article_id)

    async def search_by_vector(self, vector: str, text_keys: list[str] | None, limit: int):
        return [r async for r in self.q.search_legal_articles_by_vector(
            query_embedding=vector, text_keys=text_keys, max_rows=limit)]

    async def search_by_text(self, q: str, text_keys: list[str] | None, limit: int):
        return [r async for r in self.q.search_legal_articles_by_text(q=q, text_keys=text_keys, max_rows=limit)]

    async def by_citation(self, text_key: str, article_num: str):
        return [r async for r in self.q.get_legal_articles_by_citation(text_key=text_key, article_num=article_num)]

    async def laws(self) -> list[legal.ListLegalLawsRow]:
        return [r async for r in self.q.list_legal_laws()]

    async def stats(self) -> legal.GetLegalCorpusStatsRow | None:
        return await self.q.get_legal_corpus_stats()

    async def upsert_seed_policy(self, p: dict[str, Any], created_by: str) -> None:
        await self.policies.upsert_seed_policy(UpsertSeedPolicyParams(
            id=UUID(p["id"]), created_by=created_by, name=p["name"], country=p["country"],
            policy_type=p["policy_type"], description=p.get("description"), status=p["status"],
            clauses=json.dumps(p["clauses"], ensure_ascii=False),
        ))
