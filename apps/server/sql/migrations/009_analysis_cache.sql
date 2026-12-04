-- One-off: the last check's verdicts by clause, so a check after an edit re-checks only what changed.
-- Safe to run more than once.
-- Run: docker compose exec -T postgres psql -U derham -d derham < apps/server/sql/migrations/009_analysis_cache.sql
ALTER TABLE contracts ADD COLUMN IF NOT EXISTS analysis_cache JSONB;
