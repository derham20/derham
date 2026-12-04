-- name: CreateChatSession :one
INSERT INTO chat_sessions (org_id, user_id, contract_id, title)
VALUES (sqlc.arg(org_id), sqlc.arg(user_id), sqlc.narg(contract_id), sqlc.arg(title))
RETURNING *;

-- name: ListChatSessions :many
SELECT s.id, s.contract_id, c.file_name AS contract_name, s.title, s.created_at, s.updated_at
FROM chat_sessions s LEFT JOIN contracts c ON c.id = s.contract_id
WHERE s.user_id = sqlc.arg(user_id) AND s.org_id = sqlc.arg(org_id)
ORDER BY s.updated_at DESC
LIMIT sqlc.arg(max_rows);

-- name: GetChatSession :one
SELECT s.id, s.contract_id, c.file_name AS contract_name, s.title, s.created_at, s.updated_at
FROM chat_sessions s LEFT JOIN contracts c ON c.id = s.contract_id
WHERE s.id = sqlc.arg(id) AND s.user_id = sqlc.arg(user_id) AND s.org_id = sqlc.arg(org_id);

-- name: ListChatMessages :many
SELECT * FROM chat_messages WHERE session_id = sqlc.arg(session_id) ORDER BY id LIMIT sqlc.arg(max_rows);

-- name: ListRecentChatMessages :many
-- The last turns, oldest first: the model's memory of the conversation.
SELECT * FROM (
    SELECT * FROM chat_messages WHERE session_id = sqlc.arg(session_id) ORDER BY id DESC LIMIT sqlc.arg(max_rows)
) recent ORDER BY id;

-- name: AddChatMessage :exec
INSERT INTO chat_messages (session_id, role, content, tool_calls, error)
VALUES (sqlc.arg(session_id), sqlc.arg(role), sqlc.arg(content), sqlc.arg(tool_calls)::jsonb, sqlc.narg(error));

-- name: TouchChatSession :exec
UPDATE chat_sessions SET updated_at = now() WHERE id = sqlc.arg(id);

-- name: DeleteChatSession :execrows
DELETE FROM chat_sessions WHERE id = sqlc.arg(id) AND user_id = sqlc.arg(user_id) AND org_id = sqlc.arg(org_id);

-- name: RenameChatSession :execrows
-- A rename doesn't move the conversation up the history: updated_at is left alone.
UPDATE chat_sessions SET title = sqlc.arg(title)
WHERE id = sqlc.arg(id) AND user_id = sqlc.arg(user_id) AND org_id = sqlc.arg(org_id);
