-- One-off: encryption keys (organisation data keys, per-file keys). Safe to run more than once.
-- Run: make migrate (or: docker compose exec -T postgres psql -U derham -d derham < this file)
CREATE TABLE IF NOT EXISTS org_keys (
    org_id      UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    version     INT NOT NULL,
    kek_version TEXT NOT NULL,          -- the master key version that wraps it ("v1"...)
    wrapped     BYTEA NOT NULL,         -- nonce + AES-256-GCM(master key, the data key)
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    retired_at  TIMESTAMPTZ,            -- no longer used to seal; kept to read old backups until destroyed
    PRIMARY KEY (org_id, version)
);

-- Each stored file has its own key, wrapped by its organisation's data key: rotating an organisation key re-wraps
-- these rows, never the files themselves.
CREATE TABLE IF NOT EXISTS object_keys (
    storage_key TEXT PRIMARY KEY,
    org_id      UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    key_version INT NOT NULL,           -- the organisation key version that wraps it
    wrapped     BYTEA NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS object_keys_org_idx ON object_keys (org_id, key_version);
