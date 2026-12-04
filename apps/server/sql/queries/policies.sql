-- name: GetPoliciesForCompliance :many
-- Explicit selection: any policy the org can see (its own or the shared pool), not deleted.
SELECT * FROM policies
WHERE id = ANY(sqlc.arg(ids)::uuid[])
  AND status <> 'deleted'
  AND (org_id = sqlc.arg(org_id) OR org_id IS NULL OR status = 'active');

-- name: ListActiveOrgPolicies :many
SELECT * FROM policies WHERE org_id = $1 AND status = 'active' ORDER BY name;

-- name: ListActiveSeedPolicies :many
SELECT * FROM policies WHERE org_id IS NULL AND status = 'active' ORDER BY name;
