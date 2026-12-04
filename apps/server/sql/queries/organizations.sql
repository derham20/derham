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

-- name: ListMembers :many
SELECT m.user_id, m.role, u.email, u.full_name, m.created_at
FROM memberships m JOIN users u ON u.id = m.user_id
WHERE m.org_id = $1
ORDER BY m.created_at;

-- name: CountOwners :one
SELECT count(*) FROM memberships WHERE org_id = $1 AND role = 'owner';

-- name: UpdateMemberRole :exec
UPDATE memberships SET role = $3 WHERE user_id = $1 AND org_id = $2;

-- name: DeleteMembership :exec
DELETE FROM memberships WHERE user_id = $1 AND org_id = $2;

-- name: ListPendingInvites :many
SELECT i.id, i.email, i.role, i.created_at, u.email AS invited_by
FROM invites i LEFT JOIN users u ON u.id = i.invited_by
WHERE i.org_id = $1 AND i.accepted_at IS NULL
ORDER BY i.created_at;

-- name: DeletePendingInvite :one
DELETE FROM invites WHERE id = $1 AND org_id = $2 AND accepted_at IS NULL RETURNING *;

-- name: GetOrganization :one
SELECT * FROM organizations WHERE id = $1;

-- name: SetOrganizationAvatar :exec
UPDATE organizations SET avatar_key = $2 WHERE id = $1;
