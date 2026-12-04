-- name: GetMembership :one
SELECT m.org_id, m.role, o.name AS org_name
FROM memberships m JOIN organizations o ON o.id = m.org_id
WHERE m.user_id = $1;
