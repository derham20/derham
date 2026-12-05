-- FR-ACC-01. viewer_id NULL: an owner (sees the whole organisation); otherwise the member whose access applies.

-- name: GetContractFor :one
SELECT * FROM contracts c
WHERE c.id = sqlc.arg(id) AND c.org_id = sqlc.arg(org_id)
  AND (sqlc.narg(viewer_id)::uuid IS NULL OR c.created_by = sqlc.narg(viewer_id)::uuid
       OR EXISTS (SELECT 1 FROM contract_assignments a
                  WHERE a.contract_id = c.id AND a.user_id = sqlc.narg(viewer_id)::uuid)
       -- FR-WF-02: a legal reviewer also sees every contract under review, and the ones they decided.
       OR c.review->>'reviewer_id' = sqlc.narg(viewer_id)::text
       OR (c.status = 'under_review' AND EXISTS (
             SELECT 1 FROM memberships m
             WHERE m.user_id = sqlc.narg(viewer_id)::uuid AND m.org_id = c.org_id AND m.role = 'legal')));

-- name: ListAssignees :many
SELECT a.contract_id, a.user_id, u.full_name, u.email, a.created_at
FROM contract_assignments a JOIN users u ON u.id = a.user_id
WHERE a.contract_id = ANY(sqlc.arg(contract_ids)::uuid[])
ORDER BY u.full_name, u.email;

-- name: AssignContract :execrows
INSERT INTO contract_assignments (contract_id, user_id, assigned_by)
VALUES ($1, $2, $3)
ON CONFLICT DO NOTHING;

-- name: UnassignContract :execrows
DELETE FROM contract_assignments WHERE contract_id = $1 AND user_id = $2;

-- name: UnassignMemberEverywhere :execrows
-- Someone leaving an organisation keeps no assignment there (they'd get it back if they ever rejoined).
DELETE FROM contract_assignments a
USING contracts c
WHERE a.contract_id = c.id AND c.org_id = sqlc.arg(org_id) AND a.user_id = sqlc.arg(user_id);
