-- FR-NOT-01: in-app notifications. Saved here, and pushed live over /notifications/ws (pg_notify on commit).
CREATE TABLE notifications (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    type       TEXT NOT NULL,  -- what happened, e.g. contract.checked, member.role_changed
    body       TEXT NOT NULL,  -- the sentence shown to the user
    link       TEXT,           -- the app page it opens, e.g. /contracts/<id>
    read_at    TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX notifications_user_created_idx ON notifications (user_id, created_at DESC);

-- What a user wants to hear about. No row: everything on.
CREATE TABLE notification_preferences (
    user_id           UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    contract_updates  BOOLEAN NOT NULL DEFAULT true,
    policy_changes    BOOLEAN NOT NULL DEFAULT true,
    approval_requests BOOLEAN NOT NULL DEFAULT true
);
