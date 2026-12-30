-- Kronomind Postgres schema, twenty-first migration: an entity's name can be purged (FL-154, ADR
-- 0049), as migrations/0021_purge_entity.sql does for SQLite. Never edit this file once it is
-- released: fix a mistake with a new migration.

ALTER TABLE entity ADD COLUMN purged_at timestamptz;

DROP TRIGGER entity_never_updated ON entity;

-- A trigger's WHEN may hold no subquery, so a function asks whether a fact is left.
CREATE FUNCTION entity_changes_only_by_purge() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT (
        OLD.purged_at IS NULL AND NEW.purged_at IS NOT NULL
    AND NEW.name = '[purged]' AND NEW.name_key = '[purged] ' || OLD.id
    AND NEW.seq IS NOT DISTINCT FROM OLD.seq AND NEW.id IS NOT DISTINCT FROM OLD.id
    AND NEW.namespace IS NOT DISTINCT FROM OLD.namespace AND NEW.type IS NOT DISTINCT FROM OLD.type
    AND NEW.created_at IS NOT DISTINCT FROM OLD.created_at
    AND NOT EXISTS (SELECT 1 FROM fact f WHERE f.subject_entity_id = OLD.id AND f.purged_at IS NULL)
    AND NOT EXISTS (SELECT 1 FROM fact f WHERE f.object_entity_id = OLD.id AND f.purged_at IS NULL)
  ) THEN
    RAISE EXCEPTION 'an entity changes only by being purged once, after every fact about it';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER entity_changes_only_by_purge BEFORE UPDATE ON entity FOR EACH ROW EXECUTE FUNCTION entity_changes_only_by_purge();
