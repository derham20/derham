-- Algerian law corpus (tools/lawscraper): one row per article of one official text, French or Arabic.
-- Loaded by `make seed-law`; read by the chat, policy discovery and the policy seeds' citations.
CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE legal_articles (
    id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    -- stable id from the export: source PDF + position, so a re-seed updates rows in place
    ref             TEXT NOT NULL UNIQUE,
    -- the law this article belongs to: "ordonnance:75-58" (doc type + number)
    text_key        TEXT NOT NULL,
    -- short English name for citations: "Civil Code (Ord. 75-58)"
    law_name        TEXT NOT NULL,
    -- official title as published
    law_title       TEXT NOT NULL,
    lang            TEXT NOT NULL CHECK (lang IN ('fr', 'ar')),
    -- base | consolidated | amends | implements | corrigendum | related | standalone | jo_issue | embedded
    doc_role        TEXT NOT NULL,
    sign_date       DATE,
    article_num     TEXT NOT NULL,
    status          TEXT NOT NULL CHECK (status IN ('original', 'modified', 'new', 'abrogated')),
    heading_path    TEXT NOT NULL DEFAULT '',
    body            TEXT NOT NULL,
    -- ok | ocr | legacy_arabic_font: OCR'd text is fine for search, quote it with the source link
    quality         TEXT NOT NULL DEFAULT 'ok',
    source_url      TEXT NOT NULL,
    page            INT,
    -- 0 = core contract laws, 1 = their amending/implementing texts, 2 = everything else (embedding order)
    priority        SMALLINT NOT NULL DEFAULT 2,
    content_hash    TEXT NOT NULL,
    embedding       vector(1024),
    embedding_model TEXT,
    tsv             tsvector GENERATED ALWAYS AS (
        to_tsvector(CASE WHEN lang = 'fr' THEN 'french'::regconfig ELSE 'arabic'::regconfig END,
                    heading_path || ' ' || body)
    ) STORED
);
CREATE INDEX legal_articles_embedding_idx ON legal_articles USING hnsw (embedding vector_cosine_ops);
CREATE INDEX legal_articles_tsv_idx ON legal_articles USING gin (tsv);
CREATE INDEX legal_articles_cite_idx ON legal_articles (text_key, article_num, lang);
