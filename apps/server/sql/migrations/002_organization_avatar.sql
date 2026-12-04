-- One-off: add the organisation picture to a database created before it. Safe to run more than once.
-- Run: docker compose exec -T postgres psql -U derham -d derham < apps/server/sql/migrations/002_organization_avatar.sql
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS avatar_key TEXT;
