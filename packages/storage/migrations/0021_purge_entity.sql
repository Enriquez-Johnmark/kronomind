-- Kronomind schema, twenty-first migration: an entity's name can be purged (FL-154, ADR 0049),
-- proven by spikes/purge-entity. Never edit this file once it is released: fix a mistake with a new
-- migration.
--
-- A purge replaces the name of an entity with the marker '[purged]' and records when. The key that
-- keeps names unique becomes '[purged] ' and the entity's identifier, so that the old name leaves
-- the index and the same name can be recorded again as another entity. The row, its identifier, its
-- type and its links stay. The trigger lets an entity change in no other way, and only once every
-- fact about it is purged, so that no fact is left that points to a name nobody can read.
--
-- What the Postgres version of this migration does differently:
--   * purged_at: timestamptz in place of fixed-format text with a CHECK.
--   * Trigger: a function, because the WHEN of a Postgres trigger may hold no subquery.

ALTER TABLE entity ADD COLUMN purged_at TEXT CHECK (purged_at IS NULL OR purged_at GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z');

DROP TRIGGER entity_never_updated;

CREATE TRIGGER entity_changes_only_by_purge BEFORE UPDATE ON entity
WHEN NOT (
      OLD.purged_at IS NULL AND NEW.purged_at IS NOT NULL
  AND NEW.name = '[purged]' AND NEW.name_key = '[purged] ' || OLD.id
  AND NEW.rowid IS OLD.rowid AND NEW.id IS OLD.id AND NEW.namespace IS OLD.namespace
  AND NEW.type IS OLD.type AND NEW.created_at IS OLD.created_at
  AND NOT EXISTS (SELECT 1 FROM fact f WHERE f.subject_entity_id = OLD.id AND f.purged_at IS NULL)
  AND NOT EXISTS (SELECT 1 FROM fact f WHERE f.object_entity_id = OLD.id AND f.purged_at IS NULL)
)
BEGIN
  SELECT RAISE(ABORT, 'an entity changes only by being purged once, after every fact about it');
END;
