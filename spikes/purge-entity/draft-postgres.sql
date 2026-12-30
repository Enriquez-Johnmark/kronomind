-- Draft of migration 0021 for PostgreSQL. A trigger's WHEN may hold no subquery, so a function asks for the facts.
ALTER TABLE entity ADD COLUMN purged_at timestamptz;
DROP TRIGGER entity_never_updated ON entity;
CREATE FUNCTION spike_entity_purge() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT (
        OLD.purged_at IS NULL AND NEW.purged_at IS NOT NULL
    AND NEW.name = '[purged]' AND NEW.name_key = '[purged] ' || OLD.id
    AND NEW.seq = OLD.seq AND NEW.id = OLD.id AND NEW.namespace = OLD.namespace
    AND NEW.type = OLD.type AND NEW.created_at = OLD.created_at
    AND NOT EXISTS (SELECT 1 FROM fact f WHERE f.namespace = OLD.namespace AND f.purged_at IS NULL
                    AND (f.subject_entity_id = OLD.id OR f.object_entity_id = OLD.id))
  ) THEN
    RAISE EXCEPTION 'an entity changes only by being purged once, after every fact about it';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER entity_changes_only_by_purge BEFORE UPDATE ON entity FOR EACH ROW EXECUTE FUNCTION spike_entity_purge();
