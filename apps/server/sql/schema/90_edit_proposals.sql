-- FR-AI-13: edits the assistant proposes in the chat. Nothing changes in the contract until someone who can open it
-- accepts; the assistant then types the change into the live document, and it is saved as a version.
CREATE TABLE edit_proposals (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    contract_id    UUID NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
    org_id         UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    session_id     UUID REFERENCES chat_sessions(id) ON DELETE SET NULL,
    requested_by   UUID REFERENCES users(id) ON DELETE SET NULL,
    kind           TEXT NOT NULL CHECK (kind IN ('replace', 'insert', 'delete')),
    target         TEXT NOT NULL,  -- the exact words concerned (replace/delete), or the passage to insert after
    new_text       TEXT NOT NULL DEFAULT '',
    rationale      TEXT NOT NULL DEFAULT '',
    status         TEXT NOT NULL DEFAULT 'pending'
                   CHECK (status IN ('pending', 'accepted', 'rejected', 'stale', 'undone')),
    base_version   INT NOT NULL,   -- the contract's version when it was proposed
    applied_text   TEXT,           -- what was actually written (the user may edit the proposal before accepting)
    decided_by     UUID REFERENCES users(id) ON DELETE SET NULL,
    decided_at     TIMESTAMPTZ,
    applied_version INT,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX edit_proposals_session_idx ON edit_proposals (session_id, created_at);
CREATE INDEX edit_proposals_contract_idx ON edit_proposals (contract_id, created_at DESC);
