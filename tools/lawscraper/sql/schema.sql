-- Algerian law corpus for the contract checker: Postgres + pgvector.
-- Embeddings: Qwen text-embedding-v4 (Alibaba Cloud Model Studio), 1024 dimensions.

CREATE EXTENSION IF NOT EXISTS vector;

-- One row per source PDF (a text in one language).
CREATE TABLE IF NOT EXISTS legal_documents (
    id            bigserial PRIMARY KEY,
    source_url    text UNIQUE NOT NULL,
    lang          text NOT NULL CHECK (lang IN ('ar', 'fr')),
    text_key      text,                 -- e.g. ordonnance:75-58 (same key in both languages)
    title         text,
    doc_type      text,
    number        text,
    sign_date     date,
    jo_number     int,
    jo_year       int,
    role          text,                 -- base | consolidated | amends | implements | jo_issue | ...
    parent_key    text,                 -- the base text this one amends or implements
    text_quality  text,                 -- ok | ocr | legacy_arabic_font
    sha256        text,
    updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS legal_documents_key ON legal_documents (text_key, lang);

-- One row per article: the unit the AI retrieves and cites.
CREATE TABLE IF NOT EXISTS legal_articles (
    id              bigserial PRIMARY KEY,
    document_id     bigint NOT NULL REFERENCES legal_documents (id) ON DELETE CASCADE,
    seq             int NOT NULL,
    text_key        text,               -- text the article belongs to (differs from the PDF's when the PDF is a compilation)
    text_title      text,
    lang            text NOT NULL,
    article_num     text NOT NULL,      -- '54', '324 bis 1', '1er', '467 مكرر'
    status          text,               -- original | modified | new | abrogated
    heading_path    text,
    body            text NOT NULL,
    footnotes       jsonb NOT NULL DEFAULT '[]',   -- amendment history ("Modifié par la loi n° 05-10 ...")
    page            int,
    quality         text,
    content_hash    text NOT NULL,      -- re-embed only when the text changes
    embedding       vector(1024),
    embedding_model text,
    embedded_at     timestamptz,
    tsv             tsvector GENERATED ALWAYS AS (
                        to_tsvector(CASE WHEN lang = 'fr' THEN 'french'::regconfig ELSE 'arabic'::regconfig END,
                                    coalesce(heading_path, '') || ' ' || body)) STORED,
    UNIQUE (document_id, seq)
);
CREATE INDEX IF NOT EXISTS legal_articles_key ON legal_articles (text_key, article_num, lang);
CREATE INDEX IF NOT EXISTS legal_articles_tsv ON legal_articles USING gin (tsv);
CREATE INDEX IF NOT EXISTS legal_articles_embedding ON legal_articles
    USING hnsw (embedding vector_cosine_ops);

-- Structured rules the checker applies; `basis` points at the articles that ground each rule.
CREATE TABLE IF NOT EXISTS contract_rules (
    rule_id        text PRIMARY KEY,    -- civil.form.lease_written
    area           text NOT NULL,       -- general | commercial | employment | consumer | ...
    title          text NOT NULL,
    applies_to     jsonb NOT NULL,      -- {"contract_types": [...], "parties": [...], "conditions": "..."}
    requirement    text NOT NULL,
    check_hint     text,                -- what to look for in the contract
    sanction       text NOT NULL,       -- nullite_absolue | nullite_relative | clause_reputee_non_ecrite | ...
    severity       text NOT NULL,       -- blocking | major | minor | info
    basis          jsonb NOT NULL,      -- [{"text_key": "ordonnance:75-58", "article": "467 bis"}]
    in_force_from  date,
    in_force_to    date,
    review_status  text NOT NULL DEFAULT 'draft',   -- draft | lawyer_reviewed
    notes          text,
    updated_at     timestamptz NOT NULL DEFAULT now()
);

-- Every rule with the article text it cites, both languages: what the checker quotes back.
CREATE OR REPLACE VIEW rule_evidence AS
SELECT r.rule_id, r.severity, b ->> 'text_key' AS text_key, b ->> 'article' AS article_num,
       a.lang, a.status, a.body, d.source_url
FROM contract_rules r
CROSS JOIN LATERAL jsonb_array_elements(r.basis) AS b
LEFT JOIN legal_articles a
       ON a.text_key = b ->> 'text_key' AND a.article_num = b ->> 'article'
LEFT JOIN legal_documents d ON d.id = a.document_id;
