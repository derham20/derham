-- One-off: the document type (it decides which policies apply), and each version's text kept so it can be read
-- again. Safe to run more than once. Versions saved before this keep NULL text: they can't be reopened.
-- Run: docker compose exec -T postgres psql -U derham -d derham < apps/server/sql/migrations/006_document_type_and_version_text.sql
ALTER TABLE contracts ADD COLUMN IF NOT EXISTS document_type TEXT;
ALTER TABLE contract_versions ADD COLUMN IF NOT EXISTS sections TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE contract_versions ADD COLUMN IF NOT EXISTS content TEXT;
ALTER TABLE contract_versions ADD COLUMN IF NOT EXISTS content_doc JSONB;
-- A contract's latest version is its current text: keep that much for versions saved before.
UPDATE contract_versions v SET content = c.content, content_doc = c.content_doc
FROM contracts c
WHERE v.contract_id = c.id AND v.version = c.version AND v.content IS NULL;
