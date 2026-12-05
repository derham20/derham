-- name: ListKeyFields :many
SELECT * FROM key_field_definitions WHERE document_type = $1 ORDER BY position, created_at;

-- name: AddKeyField :exec
INSERT INTO key_field_definitions (document_type, key, label, description, source, position)
VALUES ($1, $2, $3, $4, $5, $6)
ON CONFLICT (document_type, key) DO NOTHING;

-- name: GetResearch :one
SELECT * FROM document_type_research WHERE document_type = $1;

-- name: MarkResearched :exec
INSERT INTO document_type_research (document_type, model) VALUES ($1, $2)
ON CONFLICT (document_type) DO NOTHING;
