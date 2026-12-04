-- name: GetMembership :one
SELECT m.org_id, m.role, o.name AS org_name
FROM memberships m JOIN organizations o ON o.id = m.org_id
WHERE m.user_id = $1;

-- name: CreateOrganization :one
INSERT INTO organizations (name) VALUES ($1) RETURNING *;

-- name: CreateMembership :exec
INSERT INTO memberships (user_id, org_id, role) VALUES ($1, $2, $3);

-- name: CreateInvite :one
INSERT INTO invites (org_id, email, role, invited_by) VALUES ($1, $2, $3, $4) RETURNING *;

-- name: GetPendingInvite :one
SELECT * FROM invites WHERE org_id = $1 AND email = $2 AND accepted_at IS NULL;

-- name: GetFirstPendingInviteByEmail :one
SELECT * FROM invites WHERE email = $1 AND accepted_at IS NULL ORDER BY created_at LIMIT 1;

-- name: AcceptInvite :exec
UPDATE invites SET accepted_at = now() WHERE id = $1;
