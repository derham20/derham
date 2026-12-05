-- One-off: reviews (FR-WF-02). Each contract keeps its last review decision (who approved, rejected or asked for
-- changes to which clauses, and why), and a contract can be sent back with changes requested. Safe to run more than
-- once.
-- Run: make migrate (or: docker compose exec -T postgres psql -U derham -d derham < this file)
ALTER TABLE contracts ADD COLUMN IF NOT EXISTS review JSONB;
ALTER TABLE contracts DROP CONSTRAINT IF EXISTS contracts_status_check;
ALTER TABLE contracts ADD CONSTRAINT contracts_status_check
    CHECK (status IN ('draft', 'under_review', 'changes_requested', 'approved', 'rejected', 'signed', 'processing_failed'));
