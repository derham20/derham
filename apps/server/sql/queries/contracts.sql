-- name: CreateContract :one
INSERT INTO contracts (org_id, created_by, file_name, category, content, extraction, compliance)
VALUES ($1, $2, $3, $4, $5, $6, $7)
RETURNING *;

-- name: GetContract :one
SELECT * FROM contracts WHERE id = $1 AND org_id = $2;

-- name: ListContracts :many
SELECT * FROM contracts
WHERE org_id = sqlc.arg(org_id)
  AND (sqlc.narg(status)::text IS NULL OR status = sqlc.narg(status)::text)
ORDER BY
  CASE WHEN sqlc.arg(sort)::text = 'created_at_asc'    THEN created_at END ASC,
  CASE WHEN sqlc.arg(sort)::text = 'created_at_desc'   THEN created_at END DESC,
  CASE WHEN sqlc.arg(sort)::text = 'last_updated_asc'  THEN last_updated END ASC,
  CASE WHEN sqlc.arg(sort)::text = 'last_updated_desc' THEN last_updated END DESC,
  CASE WHEN sqlc.arg(sort)::text = 'file_name_asc'     THEN file_name END ASC,
  CASE WHEN sqlc.arg(sort)::text = 'file_name_desc'    THEN file_name END DESC,
  CASE WHEN sqlc.arg(sort)::text = 'status_asc'        THEN status END ASC,
  CASE WHEN sqlc.arg(sort)::text = 'status_desc'       THEN status END DESC,
  id
LIMIT sqlc.arg(lim) OFFSET sqlc.arg(off);

-- name: DeleteContract :execrows
DELETE FROM contracts WHERE id = $1 AND org_id = $2;

-- name: InsertContractVersion :exec
INSERT INTO contract_versions (contract_id, version, content_hash, author_id, co_author_ids, lines_added, lines_removed, changed_fields)
VALUES ($1, $2, $3, $4, sqlc.arg(co_author_ids)::uuid[], $5, $6, $7);

-- name: GetContractStats :one
SELECT
  count(*)::int AS total,
  count(*) FILTER (WHERE status IN ('draft', 'under_review'))::int AS pending,
  count(*) FILTER (WHERE status IN ('approved', 'signed'))::int AS completed,
  count(*) FILTER (WHERE status = 'rejected')::int AS discarded,
  -- FR-PIPE-08: treated means both stages are done, never inferred from empty fields.
  count(*) FILTER (WHERE NOT (extraction->>'status' = 'done' AND compliance->>'status' = 'done'))::int AS untreated,
  count(*) FILTER (WHERE created_by = sqlc.arg(user_id))::int AS mine
FROM contracts
WHERE org_id = sqlc.arg(org_id);

-- name: SetContractStages :exec
UPDATE contracts
SET extraction   = COALESCE(sqlc.narg(extraction)::jsonb, extraction),
    compliance   = COALESCE(sqlc.narg(compliance)::jsonb, compliance),
    status       = COALESCE(sqlc.narg(status)::text, status),
    last_updated = now()
WHERE id = sqlc.arg(id);

-- name: SaveExtraction :exec
-- content is only filled when it was empty (OCR); a user's saved text is never overwritten.
UPDATE contracts
SET content = CASE WHEN content = '' THEN sqlc.arg(content)::text ELSE content END,
    clauses = sqlc.arg(clauses), extraction = sqlc.arg(extraction), last_updated = now()
WHERE id = sqlc.arg(id);

-- name: SaveCompliance :exec
UPDATE contracts
SET findings = $2, metrics = $3, compliance_score = $4, executive_summary = $5,
    recommendation = $6, compliance = $7, last_updated = now()
WHERE id = $1;

-- name: InsertContractFile :exec
INSERT INTO contract_files (contract_id, file_name, content_type, storage_key, size_bytes, needs_ocr)
VALUES ($1, $2, $3, $4, $5, $6);

-- name: GetContractFile :one
SELECT * FROM contract_files WHERE contract_id = $1;

-- name: UpdateContractFields :one
-- FR-CON-03: only applies when expected_version still matches (optimistic concurrency).
UPDATE contracts
SET content      = COALESCE(sqlc.narg(content)::text, content),
    file_name    = COALESCE(sqlc.narg(file_name)::text, file_name),
    category     = COALESCE(sqlc.narg(category)::text, category),
    extraction   = COALESCE(sqlc.narg(extraction)::jsonb, extraction),
    compliance   = COALESCE(sqlc.narg(compliance)::jsonb, compliance),
    version      = version + 1,
    last_updated = now()
WHERE id = sqlc.arg(id) AND org_id = sqlc.arg(org_id) AND version = sqlc.arg(expected_version)
RETURNING *;

-- name: UpdateContractClauses :one
UPDATE contracts
SET clauses = sqlc.arg(clauses), content = sqlc.arg(content), compliance = sqlc.arg(compliance),
    version = version + 1, last_updated = now()
WHERE id = sqlc.arg(id) AND org_id = sqlc.arg(org_id) AND version = sqlc.arg(expected_version)
RETURNING *;

-- name: UpdateContractStatus :one
UPDATE contracts
SET status = sqlc.arg(status), signature = COALESCE(sqlc.narg(signature)::jsonb, signature),
    version = version + 1, last_updated = now()
WHERE id = sqlc.arg(id) AND org_id = sqlc.arg(org_id) AND version = sqlc.arg(expected_version)
RETURNING *;

-- name: ListContractVersions :many
SELECT * FROM contract_versions WHERE contract_id = $1 ORDER BY version DESC LIMIT $2 OFFSET $3;
