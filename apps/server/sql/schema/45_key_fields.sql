-- The key facts to find in each kind of document (salary, rent, term…): the analysis's knowledge base. It starts
-- from a built-in list, the AI researches each type once, and facts it finds in documents are added as it goes.
CREATE TABLE key_field_definitions (
    document_type TEXT NOT NULL,
    key           TEXT NOT NULL,
    label         TEXT NOT NULL,
    description   TEXT NOT NULL DEFAULT '',
    source        TEXT NOT NULL CHECK (source IN ('built_in', 'research', 'found')),
    position      INT NOT NULL DEFAULT 1000,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (document_type, key)
);

-- Which types the AI has researched (once each).
CREATE TABLE document_type_research (
    document_type TEXT PRIMARY KEY,
    model         TEXT NOT NULL,
    researched_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
