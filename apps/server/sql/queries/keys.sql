-- name: ListOrgKeys :many
SELECT * FROM org_keys WHERE org_id = $1 ORDER BY version;

-- name: InsertOrgKey :exec
-- A new data key version; two servers creating the first one at once: the first wins (then both reread).
INSERT INTO org_keys (org_id, version, kek_version, wrapped) VALUES ($1, $2, $3, $4)
ON CONFLICT (org_id, version) DO NOTHING;

-- name: RewrapOrgKey :exec
UPDATE org_keys SET kek_version = $3, wrapped = $4 WHERE org_id = $1 AND version = $2;

-- name: RetireOrgKey :exec
UPDATE org_keys SET retired_at = now() WHERE org_id = $1 AND version = $2 AND retired_at IS NULL;

-- name: DestroyOrgKey :execrows
-- Only a retired key nothing still uses: what it sealed (old backups) is unreadable from then on.
DELETE FROM org_keys WHERE org_id = $1 AND version = $2 AND retired_at IS NOT NULL;

-- name: ListAllOrgKeys :many
SELECT * FROM org_keys ORDER BY org_id, version;

-- name: GetObjectKey :one
SELECT * FROM object_keys WHERE storage_key = $1;

-- name: PutObjectKey :exec
INSERT INTO object_keys (storage_key, org_id, key_version, wrapped) VALUES ($1, $2, $3, $4)
ON CONFLICT (storage_key) DO UPDATE SET org_id = EXCLUDED.org_id, key_version = EXCLUDED.key_version,
                                        wrapped = EXCLUDED.wrapped;

-- name: ListObjectKeys :many
SELECT * FROM object_keys WHERE org_id = sqlc.arg(org_id) AND key_version <> sqlc.arg(current_version);

-- name: RewrapObjectKey :execrows
-- Compare-and-swap: only if nobody re-wrapped (or replaced) it meanwhile.
UPDATE object_keys SET key_version = sqlc.arg(new_version), wrapped = sqlc.arg(wrapped)
WHERE storage_key = sqlc.arg(storage_key) AND key_version = sqlc.arg(old_version);

-- name: DeleteObjectKey :exec
DELETE FROM object_keys WHERE storage_key = $1;
