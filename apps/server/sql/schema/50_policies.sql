-- FR-POL-01. org_id NULL = system seed policy in the shared pool.
CREATE TABLE policies (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id           UUID REFERENCES organizations(id) ON DELETE CASCADE,
    -- The frontend filters "my library" by the creator's email.
    created_by       TEXT NOT NULL,
    name             TEXT NOT NULL,
    country          TEXT NOT NULL DEFAULT 'Algeria',
    policy_type      TEXT NOT NULL,
    description      TEXT,
    version          INT NOT NULL DEFAULT 1,
    status           TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'archived', 'deleted')),
    -- [{clause_id, title, text, numeric_limits?, mandatory}]
    clauses          JSONB NOT NULL DEFAULT '[]',
    source_policy_id UUID REFERENCES policies(id) ON DELETE SET NULL,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX policies_org_idx ON policies (org_id, status);
