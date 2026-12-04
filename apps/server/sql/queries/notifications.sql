-- name: CreateNotification :one
INSERT INTO notifications (user_id, type, body, link)
VALUES ($1, $2, $3, $4)
RETURNING *;

-- name: ListNotifications :many
SELECT * FROM notifications
WHERE user_id = $1
ORDER BY created_at DESC
LIMIT sqlc.arg(max_rows);

-- name: CountUnreadNotifications :one
SELECT count(*) FROM notifications WHERE user_id = $1 AND read_at IS NULL;

-- name: MarkNotificationRead :one
UPDATE notifications SET read_at = coalesce(read_at, now())
WHERE id = $1 AND user_id = $2
RETURNING *;

-- name: MarkAllNotificationsRead :execrows
UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL;

-- name: GetNotificationPreferences :one
SELECT * FROM notification_preferences WHERE user_id = $1;

-- name: SaveNotificationPreferences :one
INSERT INTO notification_preferences (user_id, contract_updates, policy_changes, approval_requests)
VALUES ($1, $2, $3, $4)
ON CONFLICT (user_id) DO UPDATE SET
    contract_updates = EXCLUDED.contract_updates,
    policy_changes = EXCLUDED.policy_changes,
    approval_requests = EXCLUDED.approval_requests
RETURNING *;

-- name: Announce :exec
-- Delivered by Postgres to every listener once this transaction commits, never if it rolls back.
SELECT pg_notify('derham_notifications', sqlc.arg(payload)::text);
