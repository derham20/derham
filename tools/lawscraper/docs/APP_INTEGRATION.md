# Using the corpus in the app (Postgres + pgvector + Qwen)

## 1. Load

```sh
export DATABASE_URL=postgresql://user:pass@host:5432/lawdb
export DASHSCOPE_API_KEY=sk-...            # Alibaba Cloud Model Studio
# export DASHSCOPE_BASE_URL=https://dashscope.aliyuncs.com/compatible-mode/v1   # if your key is mainland China
.venv/bin/python -m lawscraper pg-init      # schema (sql/schema.sql), needs the pgvector extension
.venv/bin/python -m lawscraper pg-load      # documents + articles from data/corpus.sqlite
.venv/bin/python -m lawscraper embed        # text-embedding-v4, 1024 dims, 10 articles per call
.venv/bin/python -m lawscraper rules-check && .venv/bin/python -m lawscraper rules-load
```

Re-running `pg-load` after a new scrape updates the rows in place. An article whose text changed loses its
vector, and the next `embed` run redoes only those.

## 2. Which version of an article to trust

The same article can exist several times: the 1975 original (`role = base`), the consolidated code
(`role = consolidated`), and the amending law that rewrote it (`role = amends`). Display and cite in this order:

1. `consolidated`, if its last amendment covers the contract date;
2. otherwise `base`, plus any `amends` text whose `sign_date` is on or before the contract date.

Prefer `lang = 'ar'` when quoting the authentic text, and `fr` for reasoning. `quality = 'ocr'` or
`'legacy_arabic_font'` text is fine for retrieval but should be shown with a "source scan" link
(`legal_documents.source_url`).

## 3. Retrieval (hybrid: vectors + full text)

The query vector must come from the same model and dimensions (`text-embedding-v4`, 1024).

```sql
WITH q AS (SELECT $1::vector AS v, websearch_to_tsquery('french', $2) AS t),
sem AS (
  SELECT id, row_number() OVER (ORDER BY embedding <=> q.v) AS r
  FROM legal_articles, q WHERE lang = 'fr' ORDER BY embedding <=> q.v LIMIT 40),
lex AS (
  SELECT id, row_number() OVER (ORDER BY ts_rank(tsv, q.t) DESC) AS r
  FROM legal_articles, q WHERE tsv @@ q.t ORDER BY ts_rank(tsv, q.t) DESC LIMIT 40)
SELECT a.text_key, a.article_num, a.status, a.heading_path, a.body, d.role, d.source_url,
       coalesce(1.0 / (60 + sem.r), 0) + coalesce(1.0 / (60 + lex.r), 0) AS score   -- reciprocal rank fusion
FROM legal_articles a JOIN legal_documents d ON d.id = a.document_id
LEFT JOIN sem ON sem.id = a.id LEFT JOIN lex ON lex.id = a.id
WHERE sem.id IS NOT NULL OR lex.id IS NOT NULL
ORDER BY score DESC LIMIT 12;
```

Full text catches exact legal terms ("bail commercial", "acte authentique"); vectors catch paraphrases in
the contract.

## 4. Checking a contract

1. **Classify** the contract with the LLM into the vocabulary in `rules/vocabulary.md`: `contract_types`,
   `parties`, `features`, signature date, amount.
2. **Select rules**: every rule whose `applies_to.contract_types` contains one of the types or `any`, whose
   `in_force_from <= contract date` and (`in_force_to` is null or later).
   ```sql
   SELECT * FROM contract_rules
   WHERE (applies_to->'contract_types') ?| $1::text[]          -- e.g. '{bail,any}'
     AND (in_force_from IS NULL OR in_force_from <= $2) AND (in_force_to IS NULL OR in_force_to > $2);
   ```
3. **Evaluate each rule** with the LLM: give it the rule (`requirement`, `check_hint`), the cited article
   text (`SELECT * FROM rule_evidence WHERE rule_id = ...`) and the relevant contract passages. Ask for
   `satisfied | violated | cannot_tell` plus the contract quote it relied on.
4. **Report** violations ordered by `severity` (blocking, major, minor, info), each with the law quote and
   `sanction`. Add retrieval-based findings (step 3 of section 3) only as "to review", since they are not
   backed by a reviewed rule. Rules with `review_status = 'draft'` should be labelled as such until an
   Algerian lawyer has reviewed them.
