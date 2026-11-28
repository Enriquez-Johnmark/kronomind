-- Kronomind schema, fourteenth migration: an access label on a source (FL-108, ADR 0031). Never
-- edit this file once it is released: fix a mistake with a new migration.
--
-- A source may carry one access label, such as 'ward:a'; a caller reads a fact when at least one
-- of its sources has no label or one of the caller's. The column is nullable, so every source
-- recorded before is open and every fact reads as it did. The trigger of the fourth migration
-- names every column a source may never change; it does not name the new one, so it would let an
-- update change a label: it is replaced. A purge keeps the label, so that a purged source still
-- hides its facts from the callers it hid them from.
--
-- What the Postgres version of this migration will do differently:
--   * ALTER TABLE source ADD COLUMN access_label text, with the same CHECK.
--   * Triggers: the same rule as a PL/pgSQL trigger in place of RAISE(ABORT, ...).

ALTER TABLE source ADD COLUMN access_label TEXT CHECK (access_label IS NULL OR length(access_label) > 0);

DROP TRIGGER source_changes_only_by_purge;
CREATE TRIGGER source_changes_only_by_purge BEFORE UPDATE ON source
WHEN NOT (
      OLD.purged_at IS NULL AND NEW.purged_at IS NOT NULL
  AND NEW.content IS (CASE WHEN OLD.content IS NULL THEN NULL ELSE '[purged]' END)
  AND NEW.content_hash IS NULL AND NEW.locator IS NULL
  AND NEW.rowid IS OLD.rowid
  AND NEW.id IS OLD.id
  AND NEW.namespace IS OLD.namespace
  AND NEW.kind IS OLD.kind
  AND NEW.version IS OLD.version
  AND NEW.observed_at IS OLD.observed_at
  AND NEW.created_at IS OLD.created_at
  AND NEW.access_label IS OLD.access_label
)
BEGIN
  SELECT RAISE(ABORT, 'a source changes only by being purged once');
END;
