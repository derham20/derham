-- Encryption at rest (core/crypto.py). Each organisation has its own data keys, kept here only wrapped (encrypted)
-- by a master key that lives in the server's environment, never in the database. Versions let keys rotate without
-- downtime: every sealed value says which version sealed it.
CREATE TABLE org_keys (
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
CREATE TABLE object_keys (
    storage_key TEXT PRIMARY KEY,
    org_id      UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    key_version INT NOT NULL,           -- the organisation key version that wraps it
    wrapped     BYTEA NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX object_keys_org_idx ON object_keys (org_id, key_version);
