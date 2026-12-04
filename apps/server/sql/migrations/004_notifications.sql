-- One-off: add notifications to a database created before them. Safe to run more than once.
-- Run: make migrate (or: docker compose exec -T postgres psql -U derham -d derham < this file)
CREATE TABLE IF NOT EXISTS notifications (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    type       TEXT NOT NULL,
    body       TEXT NOT NULL,
    link       TEXT,
    read_at    TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS notifications_user_created_idx ON notifications (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS notification_preferences (
    user_id           UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    contract_updates  BOOLEAN NOT NULL DEFAULT true,
    policy_changes    BOOLEAN NOT NULL DEFAULT true,
    approval_requests BOOLEAN NOT NULL DEFAULT true
);
