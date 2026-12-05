-- name: CreateContract :one
INSERT INTO contracts (org_id, created_by, file_name, category, content, content_doc, extraction, compliance)
VALUES ($1, $2, $3, $4, $5, sqlc.arg(content_doc)::jsonb, $6, $7)
RETURNING *;

-- name: GetContract :one
SELECT * FROM contracts WHERE id = $1 AND org_id = $2;

-- name: ListContracts :many
SELECT * FROM contracts
WHERE contracts.org_id = sqlc.arg(org_id)
  AND (sqlc.narg(status)::text IS NULL OR status = sqlc.narg(status)::text)
  -- FR-ACC-01: an owner (viewer_id NULL) sees everything; anyone else, what they uploaded or were assigned.
  AND (sqlc.narg(viewer_id)::uuid IS NULL OR contracts.created_by = sqlc.narg(viewer_id)::uuid
       OR EXISTS (SELECT 1 FROM contract_assignments ca
                  WHERE ca.contract_id = contracts.id AND ca.user_id = sqlc.narg(viewer_id)::uuid)
       -- FR-WF-02: a legal reviewer also sees every contract under review, and the ones they decided.
       OR contracts.review->>'reviewer_id' = sqlc.narg(viewer_id)::text
       OR (contracts.status = 'under_review' AND EXISTS (
             SELECT 1 FROM memberships m
             WHERE m.user_id = sqlc.narg(viewer_id)::uuid AND m.org_id = contracts.org_id AND m.role = 'legal')))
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
INSERT INTO contract_versions (contract_id, version, content_hash, author_id, co_author_ids, lines_added, lines_removed,
                               changed_fields, sections, content, content_doc)
VALUES ($1, $2, $3, $4, sqlc.arg(co_author_ids)::uuid[], $5, $6, $7, sqlc.arg(sections)::text[], sqlc.narg(content)::text,
        sqlc.narg(content_doc)::jsonb);

-- name: GetContractStats :one
SELECT
  count(*)::int AS total,
  count(*) FILTER (WHERE status IN ('draft', 'under_review', 'changes_requested'))::int AS pending,
  count(*) FILTER (WHERE status IN ('approved', 'signed'))::int AS completed,
  count(*) FILTER (WHERE status = 'rejected')::int AS discarded,
  -- FR-PIPE-08: treated means both stages are done, never inferred from empty fields.
  count(*) FILTER (WHERE NOT (extraction->>'status' = 'done' AND compliance->>'status' = 'done'))::int AS untreated,
  count(*) FILTER (WHERE created_by = sqlc.arg(user_id))::int AS mine
FROM contracts
WHERE contracts.org_id = sqlc.arg(org_id)
  -- FR-ACC-01: an owner (viewer_id NULL) sees everything; anyone else, what they uploaded or were assigned.
  AND (sqlc.narg(viewer_id)::uuid IS NULL OR contracts.created_by = sqlc.narg(viewer_id)::uuid
       OR EXISTS (SELECT 1 FROM contract_assignments ca
                  WHERE ca.contract_id = contracts.id AND ca.user_id = sqlc.narg(viewer_id)::uuid)
       -- FR-WF-02: a legal reviewer also sees every contract under review, and the ones they decided.
       OR contracts.review->>'reviewer_id' = sqlc.narg(viewer_id)::text
       OR (contracts.status = 'under_review' AND EXISTS (
             SELECT 1 FROM memberships m
             WHERE m.user_id = sqlc.narg(viewer_id)::uuid AND m.org_id = contracts.org_id AND m.role = 'legal')));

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
    content_doc = CASE WHEN content = '' THEN sqlc.arg(content_doc)::jsonb ELSE content_doc END,
    clauses = sqlc.arg(clauses), extraction = sqlc.arg(extraction), last_updated = now()
WHERE id = sqlc.arg(id);

-- name: SaveCompliance :exec
UPDATE contracts
SET findings = $2, metrics = $3, compliance_score = $4, executive_summary = $5,
    recommendation = $6, compliance = $7, analysis_cache = sqlc.narg(analysis_cache)::jsonb, last_updated = now()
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
    content_doc  = COALESCE(sqlc.narg(content_doc)::jsonb, content_doc),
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
SET clauses = sqlc.arg(clauses), content = sqlc.arg(content), content_doc = sqlc.arg(content_doc)::jsonb,
    compliance = sqlc.arg(compliance),
    version = version + 1, last_updated = now()
WHERE id = sqlc.arg(id) AND org_id = sqlc.arg(org_id) AND version = sqlc.arg(expected_version)
RETURNING *;

-- name: UpdateContractStatus :one
UPDATE contracts
SET status = sqlc.arg(status), signature = COALESCE(sqlc.narg(signature)::jsonb, signature),
    review = COALESCE(sqlc.narg(review)::jsonb, review), version = version + 1, last_updated = now()
WHERE id = sqlc.arg(id) AND org_id = sqlc.arg(org_id) AND version = sqlc.arg(expected_version)
RETURNING *;

-- name: ListContractVersions :many
-- Without the kept text: a list only needs who changed what.
SELECT id, contract_id, version, content_hash, author_id, co_author_ids, sections, lines_added, lines_removed,
       changed_fields, created_at, (content_doc IS NOT NULL OR content IS NOT NULL)::bool AS kept
FROM contract_versions WHERE contract_id = $1 ORDER BY version DESC LIMIT $2 OFFSET $3;

-- name: ListKeptVersionTexts :many
-- Every version that kept its text, oldest first: who changed the text, version by version (review changes).
SELECT version, author_id, co_author_ids, content, created_at
FROM contract_versions WHERE contract_id = $1 AND content IS NOT NULL ORDER BY version;

-- name: GetContractVersion :one
SELECT * FROM contract_versions WHERE contract_id = $1 AND version = $2;

-- name: SetDocumentType :exec
-- From the analysis: the kind of document (unless a person chose it), the category too when nobody chose one,
-- and the document's profile.
UPDATE contracts SET
    document_type = CASE WHEN document_type_locked THEN document_type ELSE sqlc.arg(document_type) END,
    category = COALESCE(NULLIF(category, ''), sqlc.narg(category)),
    profile = sqlc.arg(profile)::jsonb
WHERE id = sqlc.arg(id);

-- name: ChooseDocumentType :one
-- A person sets the kind of document: the analysis won't change it again.
UPDATE contracts SET document_type = sqlc.arg(document_type), document_type_locked = true,
    last_updated = now()
WHERE id = sqlc.arg(id) AND org_id = sqlc.arg(org_id)
RETURNING *;
