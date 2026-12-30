-- Draft of migration 0021 for SQLite: an entity may be purged, once.
ALTER TABLE entity ADD COLUMN purged_at TEXT;
DROP TRIGGER entity_never_updated;
CREATE TRIGGER entity_changes_only_by_purge BEFORE UPDATE ON entity
WHEN NOT (
      OLD.purged_at IS NULL AND NEW.purged_at IS NOT NULL
  AND NEW.name = '[purged]' AND NEW.name_key = '[purged] ' || OLD.id
  AND NEW.rowid IS OLD.rowid AND NEW.id IS OLD.id AND NEW.namespace IS OLD.namespace
  AND NEW.type IS OLD.type AND NEW.created_at IS OLD.created_at
  AND NOT EXISTS (SELECT 1 FROM fact f WHERE f.namespace = OLD.namespace AND f.purged_at IS NULL
                  AND (f.subject_entity_id = OLD.id OR f.object_entity_id = OLD.id))
)
BEGIN
  SELECT RAISE(ABORT, 'an entity changes only by being purged once, after every fact about it');
END;
