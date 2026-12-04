-- One-off: move a database created before the owner/legal/member roles (admin/editor/viewer).
-- Fresh databases get the new roles from sql/schema and don't need this. Safe to run more than once.
-- Run: docker compose exec -T postgres psql -U derham -d derham < apps/server/sql/migrations/001_owner_legal_member_roles.sql
BEGIN;

ALTER TABLE memberships DROP CONSTRAINT IF EXISTS memberships_role_check;
ALTER TABLE invites DROP CONSTRAINT IF EXISTS invites_role_check;

-- Only the old roles change, so running this twice (data-import runs every migration) changes nothing.
UPDATE memberships SET role = CASE role WHEN 'admin' THEN 'owner' ELSE 'member' END
WHERE role IN ('admin', 'editor', 'viewer');
UPDATE invites SET role = CASE role WHEN 'admin' THEN 'owner' ELSE 'member' END
WHERE role IN ('admin', 'editor', 'viewer');

ALTER TABLE memberships ADD CONSTRAINT memberships_role_check CHECK (role IN ('owner', 'legal', 'member'));
ALTER TABLE invites ADD CONSTRAINT invites_role_check CHECK (role IN ('owner', 'legal', 'member'));

COMMIT;
