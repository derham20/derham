-- name: LockActivityChain :exec
SELECT pg_advisory_xact_lock(hashtext(sqlc.arg(org_id)::text));

-- name: GetLastActivityHash :one
SELECT hash FROM activity_log WHERE org_id = $1 ORDER BY id DESC LIMIT 1;

-- name: InsertActivity :exec
INSERT INTO activity_log (org_id, actor_id, action_type, target_type, target_id, metadata, created_at, prev_hash, hash)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9);
