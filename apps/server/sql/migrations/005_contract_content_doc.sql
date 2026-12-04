-- One-off: the formatted document of each contract, for databases created before it. Safe to run more than once.
-- Existing contracts keep NULL: their document is built from their text when first opened.
-- Run: docker compose exec -T postgres psql -U derham -d derham < apps/server/sql/migrations/005_contract_content_doc.sql
ALTER TABLE contracts ADD COLUMN IF NOT EXISTS content_doc JSONB;
