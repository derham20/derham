-- name: GetPoliciesForCompliance :many
-- Explicit selection: any policy the org can see (its own, or the shared pool's active ones), not deleted. Never
-- another organisation's: their rules (and text) must not reach this org's check.
SELECT * FROM policies
WHERE id = ANY(sqlc.arg(ids)::uuid[])
  AND status <> 'deleted'
  AND (org_id = sqlc.arg(org_id) OR (org_id IS NULL AND status = 'active'));

-- name: ListActiveOrgPolicies :many
SELECT * FROM policies WHERE org_id = $1 AND status = 'active' ORDER BY name;

-- name: ListActiveSeedPolicies :many
SELECT * FROM policies WHERE org_id IS NULL AND status = 'active' ORDER BY name;

-- name: UpsertSeedPolicy :exec
-- Shared-pool policies (org_id NULL) from seed/legal/policies.json. Stable ids keep imported copies linked
-- (source_policy_id); the version goes up only when the clauses change.
INSERT INTO policies (id, org_id, created_by, name, country, policy_type, description, status, clauses)
VALUES (sqlc.arg(id), NULL, sqlc.arg(created_by), sqlc.arg(name), sqlc.arg(country), sqlc.arg(policy_type),
        sqlc.arg(description), sqlc.arg(status), sqlc.arg(clauses)::jsonb)
ON CONFLICT (id) DO UPDATE SET
    name = EXCLUDED.name, country = EXCLUDED.country, policy_type = EXCLUDED.policy_type,
    description = EXCLUDED.description, status = EXCLUDED.status, clauses = EXCLUDED.clauses,
    version = CASE WHEN policies.clauses = EXCLUDED.clauses THEN policies.version ELSE policies.version + 1 END,
    updated_at = CASE WHEN policies.clauses = EXCLUDED.clauses AND policies.name = EXCLUDED.name
                      THEN policies.updated_at ELSE now() END;

-- name: ListPolicies :many
-- What an org can see: its own policies plus the shared pool (org_id NULL). Never the deleted ones.
SELECT * FROM policies
WHERE (org_id = sqlc.arg(org_id) OR org_id IS NULL)
  AND status <> 'deleted'
  AND (sqlc.narg(country)::text IS NULL OR country = sqlc.narg(country))
  AND (sqlc.narg(policy_type)::text IS NULL OR policy_type = sqlc.narg(policy_type))
  AND (sqlc.narg(status)::text IS NULL OR status = sqlc.narg(status))
  AND (sqlc.narg(created_by)::text IS NULL OR created_by = sqlc.narg(created_by))
  AND (sqlc.narg(q)::text IS NULL
       OR name ILIKE '%' || sqlc.narg(q) || '%'
       OR description ILIKE '%' || sqlc.narg(q) || '%'
       OR policy_type ILIKE '%' || sqlc.narg(q) || '%')
ORDER BY (org_id IS NULL), lower(name), id
LIMIT sqlc.arg(max_rows);

-- name: GetVisiblePolicy :one
SELECT * FROM policies
WHERE id = sqlc.arg(id) AND (org_id = sqlc.arg(org_id) OR org_id IS NULL) AND status <> 'deleted';

-- name: ListPolicyCountries :many
SELECT DISTINCT country FROM policies
WHERE (org_id = sqlc.arg(org_id) OR org_id IS NULL) AND status <> 'deleted'
ORDER BY country;

-- name: ListPolicyTypes :many
SELECT DISTINCT policy_type FROM policies
WHERE (org_id = sqlc.arg(org_id) OR org_id IS NULL) AND status <> 'deleted'
ORDER BY policy_type;

-- name: CreatePolicy :one
INSERT INTO policies (org_id, created_by, name, country, policy_type, description, status, clauses,
                      source_policy_id)
VALUES (sqlc.arg(org_id), sqlc.arg(created_by), sqlc.arg(name), sqlc.arg(country), sqlc.arg(policy_type),
        sqlc.narg(description), sqlc.arg(status), sqlc.arg(clauses)::jsonb, sqlc.narg(source_policy_id))
RETURNING *;

-- name: UpdatePolicy :one
-- Only the org's own policies; the shared pool is read-only (import a copy to change it). Every save is a
-- new version.
UPDATE policies
SET name        = COALESCE(sqlc.narg(name), name),
    description = COALESCE(sqlc.narg(description), description),
    clauses     = COALESCE(sqlc.narg(clauses)::jsonb, clauses),
    status      = COALESCE(sqlc.narg(status), status),
    version     = version + 1,
    updated_at  = now()
WHERE id = sqlc.arg(id) AND org_id = sqlc.arg(org_id) AND status <> 'deleted'
RETURNING *;

-- name: SoftDeletePolicy :execrows
-- Kept as 'deleted' rather than removed: past compliance reports still name it.
UPDATE policies SET status = 'deleted', updated_at = now()
WHERE id = sqlc.arg(id) AND org_id = sqlc.arg(org_id) AND status <> 'deleted';

-- name: ListOrgPolicyNames :many
SELECT name FROM policies WHERE org_id = sqlc.arg(org_id) AND status <> 'deleted';
