-- One-off: co-authors on contract versions, for databases created before live co-editing. Safe to run more than once.
-- Run: docker compose exec -T postgres psql -U derham -d derham < apps/server/sql/migrations/003_contract_version_co_authors.sql
ALTER TABLE contract_versions ADD COLUMN IF NOT EXISTS co_author_ids UUID[] NOT NULL DEFAULT '{}';
