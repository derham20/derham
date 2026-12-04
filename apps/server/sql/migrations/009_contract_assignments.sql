-- One-off: contract assignments for a database created before them. Safe to run more than once.
-- After it, members see only the contracts they uploaded or are assigned; owners still see all of them.
-- Run: make migrate
CREATE TABLE IF NOT EXISTS contract_assignments (
    contract_id UUID NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
    user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    assigned_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (contract_id, user_id)
);
CREATE INDEX IF NOT EXISTS contract_assignments_user_idx ON contract_assignments (user_id);
