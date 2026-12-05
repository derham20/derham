CREATE TABLE contracts (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id            UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    created_by        UUID REFERENCES users(id) ON DELETE SET NULL,
    file_name         TEXT NOT NULL,
    category          TEXT,
    -- What kind of document it is, as the analysis read it (DocumentType in pipeline.py): decides which policies
    -- and laws apply. NULL: not analysed yet.
    document_type     TEXT,
    document_type_locked BOOLEAN NOT NULL DEFAULT false,  -- chosen by a person: the analysis keeps it
    -- What the analysis read about the document as a whole (parties, international or not, governing law,
    -- currencies, features…): the context every clause is checked in (contracts/compliance.py).
    profile           JSONB,
    -- The last compliance check's verdicts by clause text, so the next check after an edit re-checks only the
    -- clauses that changed (contracts/compliance.py). Not sent to clients.
    analysis_cache    JSONB,
    content           TEXT NOT NULL DEFAULT '',
    -- The formatted document (fonts, colours, layout) in the editor's format; `content` is its text, for analysis.
    -- NULL: none yet (written before it existed): built from `content`.
    content_doc       JSONB,
    status            TEXT NOT NULL DEFAULT 'draft'
                      CHECK (status IN ('draft', 'under_review', 'changes_requested', 'approved', 'rejected', 'signed',
                                        'processing_failed')),
    version           INT NOT NULL DEFAULT 1,
    -- Pipeline output (FR-PIPE-01, FR-AI-01/02). Only ever what the LLM returned.
    clauses           JSONB NOT NULL DEFAULT '[]',
    findings          JSONB NOT NULL DEFAULT '[]',
    metrics           JSONB,
    compliance_score  DOUBLE PRECISION,
    executive_summary TEXT,
    recommendation    TEXT,
    -- FR-PIPE-06: per-stage state {status, error, updated_at, policy_ids?}
    extraction        JSONB NOT NULL,
    compliance        JSONB NOT NULL,
    signature         JSONB,
    -- The last review decision: {reviewer_id, reviewer_name, reviewer_role, decision, note, decided_at,
    -- clause_requests: [{clause_id, heading, note}]} (the clauses to change, on changes_requested). A legal reviewer
    -- keeps access to the contracts they decided (FR-WF-02).
    review            JSONB,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    uploaded_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_updated      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX contracts_org_created_idx ON contracts (org_id, created_at DESC);

-- FR-AUD-02: one row per save, computed by the backend.
CREATE TABLE contract_versions (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    contract_id    UUID NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
    version        INT NOT NULL,
    content_hash   TEXT NOT NULL,
    author_id      UUID REFERENCES users(id) ON DELETE SET NULL,
    -- Others who edited this version with the author, live in the same section (FR-COL-02).
    co_author_ids  UUID[] NOT NULL DEFAULT '{}',
    sections       TEXT[] NOT NULL DEFAULT '{}',  -- the sections a live change touched
    -- The version as it was, to read it again (NULL for versions saved before they were kept).
    content        TEXT,
    content_doc    JSONB,
    lines_added    INT NOT NULL DEFAULT 0,
    lines_removed  INT NOT NULL DEFAULT 0,
    changed_fields TEXT[] NOT NULL DEFAULT '{}',
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (contract_id, version)
);
