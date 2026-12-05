-- name: CreateEditProposal :one
INSERT INTO edit_proposals (contract_id, org_id, session_id, requested_by, kind, target, new_text, rationale,
                            base_version)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
RETURNING *;

-- name: GetEditProposal :one
SELECT * FROM edit_proposals WHERE id = $1 AND contract_id = $2 AND org_id = $3;

-- name: ListSessionProposals :many
SELECT * FROM edit_proposals WHERE session_id = $1 ORDER BY created_at;

-- name: DecideEditProposal :one
-- Only a pending one is decided (accepted, rejected or found stale), so two clicks can't apply it twice.
UPDATE edit_proposals
SET status = sqlc.arg(status), decided_by = sqlc.arg(decided_by), decided_at = now(),
    applied_text = sqlc.narg(applied_text), applied_version = sqlc.narg(applied_version)
WHERE id = sqlc.arg(id) AND status = 'pending'
RETURNING *;

-- name: UndoEditProposal :one
UPDATE edit_proposals SET status = 'undone', decided_by = sqlc.arg(decided_by), decided_at = now(),
                          applied_version = sqlc.narg(applied_version)
WHERE id = sqlc.arg(id) AND status = 'accepted'
RETURNING *;
