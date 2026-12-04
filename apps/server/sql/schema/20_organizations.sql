CREATE TABLE organizations (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name       TEXT NOT NULL,
    avatar_key TEXT,  -- the organisation's picture in file storage; NULL: none (the UI shows its initial)
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- One organisation per user (PRD), so user_id is the key.
CREATE TABLE memberships (
    user_id    UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    org_id     UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    role       TEXT NOT NULL CHECK (role IN ('owner', 'legal', 'member')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX memberships_org_id_idx ON memberships (org_id);

-- Pending until the invitee registers with this email (they then auto-join).
CREATE TABLE invites (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id      UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    email       TEXT NOT NULL,
    role        TEXT NOT NULL CHECK (role IN ('owner', 'legal', 'member')),
    invited_by  UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    accepted_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX invites_pending_uq ON invites (org_id, email) WHERE accepted_at IS NULL;
