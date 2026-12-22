-- Kronomind Postgres schema, twentieth migration: whether a caller is an approver (FL-135, ADR
-- 0042), as migrations/0020_add_caller_can_approve.sql does for SQLite. Never edit this file once
-- it is released: fix a mistake with a new migration.

ALTER TABLE caller ADD COLUMN can_approve boolean NOT NULL DEFAULT false;

DROP TRIGGER caller_changes_only_by_revocation ON caller;

CREATE TRIGGER caller_changes_only_by_revocation BEFORE UPDATE ON caller FOR EACH ROW
WHEN (NOT (
      OLD.revoked_at IS NULL AND NEW.revoked_at IS NOT NULL
  AND NEW.seq IS NOT DISTINCT FROM OLD.seq AND NEW.id IS NOT DISTINCT FROM OLD.id
  AND NEW.namespace IS NOT DISTINCT FROM OLD.namespace AND NEW.name IS NOT DISTINCT FROM OLD.name
  AND NEW.access_labels IS NOT DISTINCT FROM OLD.access_labels AND NEW.created_at IS NOT DISTINCT FROM OLD.created_at
  AND NEW.can_approve IS NOT DISTINCT FROM OLD.can_approve
))
EXECUTE FUNCTION kronomind_refuse('a caller changes only by being revoked once');
