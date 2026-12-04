-- Original upload, kept only when its text needs OCR inside the extraction job.
CREATE TABLE contract_files (
    contract_id  UUID PRIMARY KEY REFERENCES contracts(id) ON DELETE CASCADE,
    file_name    TEXT NOT NULL,
    content_type TEXT NOT NULL,
    data         BYTEA NOT NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
