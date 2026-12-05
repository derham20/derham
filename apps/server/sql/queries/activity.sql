-- name: LockActivityChain :exec
SELECT pg_advisory_xact_lock(hashtext(sqlc.arg(org_id)::text));

-- name: GetLastActivityHash :one
SELECT hash FROM activity_log WHERE org_id = $1 ORDER BY id DESC LIMIT 1;

-- name: InsertActivity :exec
INSERT INTO activity_log (org_id, actor_id, action_type, target_type, target_id, metadata, created_at, prev_hash, hash)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9);

-- name: ListContractChanges :many
-- The org's recent contract edits, newest first (the home feed, FR-COL-02): each saved version with who made it.
SELECT a.id, a.action_type, a.created_at, a.metadata::text AS metadata,
       c.id AS contract_id, c.file_name AS contract_name,
       v.version, v.lines_added, v.lines_removed,
       u.id AS author_id, u.full_name AS author_name, u.email AS author_email,
       COALESCE((SELECT json_agg(json_build_object('id', cu.id, 'full_name', cu.full_name, 'email', cu.email)
                                 ORDER BY cu.full_name)
                 FROM users cu WHERE cu.id = ANY(v.co_author_ids)), '[]')::text AS co_authors
FROM activity_log a
JOIN contracts c ON c.id::text = a.target_id AND c.org_id = a.org_id
JOIN contract_versions v ON v.contract_id = c.id AND v.version = (a.metadata->>'version')::int
LEFT JOIN users u ON u.id = a.actor_id
WHERE a.org_id = sqlc.arg(org_id)
  AND a.action_type IN ('contract.edited', 'contract.updated')
  AND (sqlc.narg(before_id)::bigint IS NULL OR a.id < sqlc.narg(before_id)::bigint)
  -- FR-ACC-01: an owner (viewer_id NULL) sees everything; anyone else, what they uploaded or were assigned.
  AND (sqlc.narg(viewer_id)::uuid IS NULL OR c.created_by = sqlc.narg(viewer_id)::uuid
       OR EXISTS (SELECT 1 FROM contract_assignments ca
                  WHERE ca.contract_id = c.id AND ca.user_id = sqlc.narg(viewer_id)::uuid)
       -- FR-WF-02: a legal reviewer also sees every contract under review, and the ones they decided.
       OR c.review->>'reviewer_id' = sqlc.narg(viewer_id)::text
       OR (c.status = 'under_review' AND EXISTS (
             SELECT 1 FROM memberships m
             WHERE m.user_id = sqlc.narg(viewer_id)::uuid AND m.org_id = c.org_id AND m.role = 'legal')))
ORDER BY a.id DESC
LIMIT sqlc.arg(max_rows);

-- name: CountActivityByDay :many
-- What people did each day (not the automatic steps, which have no actor), in the viewer's time zone: everyone in
-- the organisation, or one person (actor_id).
SELECT ((a.created_at AT TIME ZONE sqlc.arg(tz)::text)::date)::text AS day, count(*)::int AS actions
FROM activity_log a
WHERE a.org_id = sqlc.arg(org_id) AND a.actor_id IS NOT NULL
  AND (sqlc.narg(actor_id)::uuid IS NULL OR a.actor_id = sqlc.narg(actor_id)::uuid)
  AND a.created_at >= sqlc.arg(since)::timestamptz
GROUP BY day
ORDER BY day;

-- name: ListActivityOnDay :many
-- One day's actions, newest first, with who did each and the contract it concerns.
SELECT a.id, a.action_type, a.target_type, a.target_id, a.metadata::text AS metadata, a.created_at,
       u.id AS actor_id, u.full_name AS actor_name, u.email AS actor_email, c.file_name AS contract_name
FROM activity_log a
JOIN users u ON u.id = a.actor_id
LEFT JOIN contracts c ON a.target_type = 'contract' AND c.id::text = a.target_id
WHERE a.org_id = sqlc.arg(org_id)
  AND (sqlc.narg(actor_id)::uuid IS NULL OR a.actor_id = sqlc.narg(actor_id)::uuid)
  AND (a.created_at AT TIME ZONE sqlc.arg(tz)::text)::date = sqlc.arg(day)::date
ORDER BY a.id DESC
LIMIT 200;
