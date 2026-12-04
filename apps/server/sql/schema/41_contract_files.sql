-- The original upload. The bytes live in object storage (RustFS); this row points at them.
CREATE TABLE contract_files (
    contract_id  UUID PRIMARY KEY REFERENCES contracts(id) ON DELETE CASCADE,
    file_name    TEXT NOT NULL,
    content_type TEXT NOT NULL,
    storage_key  TEXT NOT NULL,
    size_bytes   BIGINT NOT NULL,
    -- True when the file has no text layer (scan/photo): the extraction job runs OCR on it.
    needs_ocr    BOOLEAN NOT NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
