-- FR-ACC-01: who may open a contract. Owners see every contract of their organisation; anyone else sees the
-- contracts they uploaded and the ones an owner assigned to them here.
CREATE TABLE contract_assignments (
    contract_id UUID NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
    user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    assigned_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (contract_id, user_id)
);
CREATE INDEX contract_assignments_user_idx ON contract_assignments (user_id);
