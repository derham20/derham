-- name: UpsertLegalArticle :exec
-- A changed text loses its vector, so the next embedding pass redoes only that article.
INSERT INTO legal_articles (ref, text_key, law_name, law_title, lang, doc_role, sign_date, article_num, status,
                            heading_path, body, quality, source_url, page, priority, content_hash)
VALUES (sqlc.arg(ref), sqlc.arg(text_key), sqlc.arg(law_name), sqlc.arg(law_title), sqlc.arg(lang),
        sqlc.arg(doc_role), sqlc.narg(sign_date), sqlc.arg(article_num), sqlc.arg(status), sqlc.arg(heading_path),
        sqlc.arg(body), sqlc.arg(quality), sqlc.arg(source_url), sqlc.narg(page), sqlc.arg(priority),
        sqlc.arg(content_hash))
ON CONFLICT (ref) DO UPDATE SET
    text_key = EXCLUDED.text_key, law_name = EXCLUDED.law_name, law_title = EXCLUDED.law_title,
    lang = EXCLUDED.lang, doc_role = EXCLUDED.doc_role, sign_date = EXCLUDED.sign_date,
    article_num = EXCLUDED.article_num, status = EXCLUDED.status, heading_path = EXCLUDED.heading_path,
    body = EXCLUDED.body, quality = EXCLUDED.quality, source_url = EXCLUDED.source_url, page = EXCLUDED.page,
    priority = EXCLUDED.priority, content_hash = EXCLUDED.content_hash,
    embedding = CASE WHEN legal_articles.content_hash = EXCLUDED.content_hash THEN legal_articles.embedding END,
    embedding_model = CASE WHEN legal_articles.content_hash = EXCLUDED.content_hash
                           THEN legal_articles.embedding_model END;

-- name: DeleteLegalArticlesExcept :execrows
-- Articles that disappeared from the export (a parser fix, a corrected key).
DELETE FROM legal_articles WHERE NOT (ref = ANY(sqlc.arg(refs)::text[]));

-- name: ListLegalArticlesToEmbed :many
SELECT id, law_name, article_num, heading_path, body, content_hash
FROM legal_articles
WHERE (embedding IS NULL OR embedding_model IS DISTINCT FROM sqlc.arg(model)::text) AND status <> 'abrogated'
ORDER BY priority, id
LIMIT sqlc.arg(max_rows);

-- name: SetLegalArticleEmbedding :exec
UPDATE legal_articles
SET embedding = (sqlc.arg(embedding)::text)::vector, embedding_model = sqlc.arg(model)::text
WHERE id = sqlc.arg(id);

-- name: SearchLegalArticlesByVector :many
-- Nearest articles by meaning (cosine distance, 0 = same direction). text_keys NULL = the whole corpus.
SELECT id, ref, text_key, law_name, law_title, lang, doc_role, sign_date, article_num, status, heading_path, body, quality,
       source_url, page, (embedding <=> (sqlc.arg(query_embedding)::text)::vector)::float8 AS distance
FROM legal_articles
WHERE embedding IS NOT NULL AND status <> 'abrogated'
  AND (sqlc.narg(text_keys)::text[] IS NULL OR text_key = ANY(sqlc.narg(text_keys)::text[]))
ORDER BY embedding <=> (sqlc.arg(query_embedding)::text)::vector
LIMIT sqlc.arg(max_rows);

-- name: SearchLegalArticlesByText :many
-- Exact legal terms ("bail commercial", "acte authentique"), stemmed in French and Arabic.
SELECT a.id, a.ref, a.text_key, a.law_name, a.law_title, a.lang, a.doc_role, a.sign_date, a.article_num, a.status,
       a.heading_path, a.body, a.quality, a.source_url, a.page, ts_rank(a.tsv, q.query)::float8 AS rank
FROM legal_articles a,
     (SELECT websearch_to_tsquery('french', sqlc.arg(q)::text) || websearch_to_tsquery('arabic', sqlc.arg(q)::text)
         AS query) q
WHERE a.tsv @@ q.query AND a.status <> 'abrogated'
  AND (sqlc.narg(text_keys)::text[] IS NULL OR a.text_key = ANY(sqlc.narg(text_keys)::text[]))
ORDER BY rank DESC
LIMIT sqlc.arg(max_rows);

-- name: GetLegalArticlesByCitation :many
-- Every stored version of one article (French/Arabic, base/consolidated/amending text).
SELECT id, ref, text_key, law_name, law_title, lang, doc_role, sign_date, article_num, status, heading_path, body, quality,
       source_url, page
FROM legal_articles
WHERE text_key = sqlc.arg(text_key) AND article_num = sqlc.arg(article_num)
ORDER BY (doc_role = 'consolidated') DESC, (lang = 'fr') DESC, id
LIMIT 10;

-- name: GetLegalCorpusStats :one
SELECT count(*)::bigint AS articles, count(embedding)::bigint AS embedded,
       count(*) FILTER (WHERE status <> 'abrogated')::bigint AS embeddable,
       count(DISTINCT text_key)::bigint AS laws
FROM legal_articles;

-- name: ListLegalLaws :many
-- One row per law in the corpus, to resolve "Civil Code" or "75-58" to a text_key.
SELECT text_key, law_name, min(law_title) AS law_title, count(*)::bigint AS articles
FROM legal_articles GROUP BY text_key, law_name ORDER BY count(*) DESC;
