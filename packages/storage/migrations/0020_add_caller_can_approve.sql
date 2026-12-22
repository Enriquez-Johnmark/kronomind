-- Kronomind schema, twentieth migration: whether a caller is an approver (FL-135, ADR 0042). Never
-- edit this file once it is released: fix a mistake with a new migration.
--
-- An approver may approve or reject proposals through the API, never one its own request made.
-- The mark is set when the caller is created and, as the rest of a caller, never changes: the
-- trigger that lets a caller change only by its revocation is replaced to cover it. Every caller
-- written before this migration is not an approver.
--
-- What the Postgres version of this migration does differently:
--   * can_approve: boolean in place of an integer 0 or 1.

ALTER TABLE caller ADD COLUMN can_approve INTEGER NOT NULL DEFAULT 0 CHECK (can_approve IN (0, 1));

DROP TRIGGER caller_changes_only_by_revocation;

CREATE TRIGGER caller_changes_only_by_revocation BEFORE UPDATE ON caller
WHEN NOT (
      OLD.revoked_at IS NULL AND NEW.revoked_at IS NOT NULL
  AND NEW.rowid IS OLD.rowid AND NEW.id IS OLD.id AND NEW.namespace IS OLD.namespace
  AND NEW.name IS OLD.name AND NEW.access_labels IS OLD.access_labels AND NEW.created_at IS OLD.created_at
  AND NEW.can_approve IS OLD.can_approve
)
BEGIN
  SELECT RAISE(ABORT, 'a caller changes only by being revoked once');
END;
