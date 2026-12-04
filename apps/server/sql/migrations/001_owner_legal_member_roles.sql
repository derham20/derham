-- One-off: move a database created before the owner/legal/member roles (admin/editor/viewer).
-- Fresh databases get the new roles from sql/schema and don't need this.
-- Run: docker compose exec -T postgres psql -U derham -d derham < apps/server/sql/migrations/001_owner_legal_member_roles.sql
BEGIN;

ALTER TABLE memberships DROP CONSTRAINT memberships_role_check;
ALTER TABLE invites DROP CONSTRAINT invites_role_check;

UPDATE memberships SET role = CASE role WHEN 'admin' THEN 'owner' ELSE 'member' END;
UPDATE invites SET role = CASE role WHEN 'admin' THEN 'owner' ELSE 'member' END;

ALTER TABLE memberships ADD CONSTRAINT memberships_role_check CHECK (role IN ('owner', 'legal', 'member'));
ALTER TABLE invites ADD CONSTRAINT invites_role_check CHECK (role IN ('owner', 'legal', 'member'));

COMMIT;
