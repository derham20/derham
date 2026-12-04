"""FR-POL-05: draft candidate policies for a field of business from the Algerian law corpus.

Every clause rests on articles the search returned; the citations and source links are built here from those
articles, never written by the model, so a reviewer can open the exact text before adding the policy.
"""

from collections import Counter
from uuid import UUID

from pydantic import BaseModel, Field

from app.core.database import engine
from app.core.llm import chat_json
from app.modules.jobs.store import update_job
from app.modules.legal.citations import CitationIndex, label
from app.modules.legal.repository import LegalRepository
from app.modules.legal.service import LegalHit, LegalSearch

ALGERIA = {"algeria", "algérie", "algerie", "dz", "dza", "الجزائر"}
MAX_ARTICLES = 24
EXCERPT_CHARS = 900


class _Queries(BaseModel):
    queries: list[str] = Field(default_factory=list)


class _DraftClause(BaseModel):
    title: str
    requirement: str
    articles: list[str] = Field(default_factory=list)  # labels: "Labour Relations Law art. 18"


class _DraftPolicy(BaseModel):
    name: str
    description: str = ""
    clauses: list[_DraftClause] = Field(default_factory=list)


class _Drafts(BaseModel):
    policies: list[_DraftPolicy] = Field(default_factory=list)


def is_algeria(country: str) -> bool:
    return country.strip().lower() in ALGERIA


def article_url(hit: LegalHit) -> str:
    return f"{hit.source_url}#page={hit.page}" if hit.page else hit.source_url


def legal_basis(hits: list[LegalHit]) -> str:
    """'Civil Code (Ord. 75-58), arts. 106, 107; Commercial Code (...), art. 30', in the order cited."""
    by_law: dict[str, list[str]] = {}
    for h in hits:
        nums = by_law.setdefault(h.law_name, [])
        if h.article_num not in nums:
            nums.append(h.article_num)
    return "; ".join(f"{law}, {'arts.' if len(nums) > 1 else 'art.'} {', '.join(nums)}"
                     for law, nums in by_law.items())


async def find_articles(search: LegalSearch, policy_type: str, queries: list[str]) -> list[LegalHit]:
    """Round-robin over the queries' results, one copy per article (the French or Arabic one found first)."""
    results = [(await search.search(q, limit=10)).hits for q in [f"{policy_type} contract", *queries[:6]]]
    seen: set[tuple[str, str]] = set()
    picked: list[LegalHit] = []
    for rank in range(10):
        for hits in results:
            if rank < len(hits) and (key := (hits[rank].text_key, hits[rank].article_num)) not in seen:
                seen.add(key)
                picked.append(hits[rank])
    return picked[:MAX_ARTICLES]


def build_candidates(drafts: _Drafts, articles: list[LegalHit], country: str, policy_type: str) -> dict:
    index = CitationIndex()
    for h in articles:
        index.add(h)
    candidates, used_urls, sources = [], set(), {}
    for draft in drafts.policies[:3]:
        clauses, cited = [], []
        for c in draft.clauses[:12]:
            hits = index.resolve("[" + "; ".join(str(ref) for ref in c.articles) + "]")
            if not hits or not c.title.strip() or not c.requirement.strip():
                continue  # a clause the articles don't support is dropped, not guessed
            cited += hits
            clauses.append({"title": c.title.strip(), "text": f"{c.requirement.strip()}\n\nLegal basis: {legal_basis(hits)}."})
        if not clauses:
            continue
        for h in cited:
            sources.setdefault(article_url(h), h.law_title)
        main = Counter(h.ref for h in cited).most_common(1)[0][0]
        top = next(h for h in cited if h.ref == main)
        url = article_url(top)
        if url in used_urls:  # the dialog keys its checkboxes by source_url
            url = f"{url}{'&' if '#' in url else '#'}candidate={len(candidates) + 1}"
        used_urls.add(url)
        candidates.append({
            "name": draft.name.strip()[:200] or f"Algerian {policy_type} policy",
            "description": draft.description.strip()[:4000] or None,
            "country": country, "policy_type": policy_type,
            "source_url": url, "source_title": top.law_title,
            "clauses": clauses,
        })
    return {"candidates": candidates, "sources": [{"url": u, "title": t} for u, t in sources.items()]}


async def run_discovery(job_id: str, org_id: UUID, country: str, policy_type: str) -> None:
    del org_id  # the corpus is shared; kept for symmetry with the other jobs
    if not is_algeria(country):
        await update_job(job_id, status="failed", progress=100,
                         error="Discovery covers Algerian law for now (country: Algeria)")
        return
    await update_job(job_id, status="running", progress=10, stage_message="Choosing legal search terms")
    queries = await chat_json([
        {"role": "system", "content": "You are an Algerian business lawyer. You find the Algerian law a contract "
                                      "policy must respect."},
        {"role": "user", "content": (
            f"Field of business / policy type: {policy_type}\n\n"
            "Write 4 short search queries in French legal vocabulary (as used in Algerian codes, laws and decrees) "
            "and 2 in Arabic that find the articles of Algerian law a company's contracts in this field must "
            'respect. JSON: {"queries": ["..."]}')},
    ], _Queries)

    await update_job(job_id, progress=30, stage_message="Searching Algerian law")
    async with engine.connect() as conn:
        articles = await find_articles(LegalSearch(LegalRepository(conn)), policy_type, queries.queries)
    if not articles:
        await update_job(job_id, status="completed", progress=100, stage_message="No matching law found",
                         result={"candidates": [], "sources": []})
        return

    await update_job(job_id, progress=55, stage_message=f"Drafting policies from {len(articles)} articles")
    listing = "\n\n".join(
        f"[{label(h)}] {h.law_title}" + (f"\n{h.heading_path}" if h.heading_path else "")
        + f"\n{h.excerpt(EXCERPT_CHARS)}"
        for h in articles)
    drafts = await chat_json([
        {"role": "system", "content": (
            "You draft company contract policies grounded only in the Algerian law articles given. Never cite or "
            "invent law that is not in the list. Write in English.")},
        {"role": "user", "content": (
            f"Field / policy type: {policy_type}\nCountry: Algeria\n\nArticles:\n{listing}\n\n"
            f"Draft 1 to 3 distinct policies a company could apply when reviewing {policy_type} contracts. Each has "
            "3 to 10 clauses. Each clause is a rule a contract must satisfy: a short title, the requirement (concrete: "
            "amounts, deadlines, forms, when the article gives them) and the labels of the articles it rests on, exactly as "
            "written in the list. "
            "Use only the articles above; leave out anything they don't support. "
            'JSON: {"policies": [{"name": "...", "description": "...", '
            '"clauses": [{"title": "...", "requirement": "...", '
            '"articles": ["Labour Relations Law art. 18", "Civil Code art. 106"]}]}]}')},
    ], _Drafts)

    result = build_candidates(drafts, articles, "Algeria", policy_type)
    n = len(result["candidates"])
    await update_job(job_id, status="completed", progress=100, result=result,
                     stage_message=f"{n} candidate polic{'y' if n == 1 else 'ies'} from Algerian law")
