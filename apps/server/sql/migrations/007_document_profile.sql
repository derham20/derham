-- One-off: the document's profile (context for checking each clause) and whether a person chose its type.
-- Safe to run more than once.
-- Run: docker compose exec -T postgres psql -U derham -d derham < apps/server/sql/migrations/007_document_profile.sql
ALTER TABLE contracts ADD COLUMN IF NOT EXISTS document_type_locked BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE contracts ADD COLUMN IF NOT EXISTS profile JSONB;
