-- Kronomind schema, sixteenth migration: recording a fact is a read (FL-114, Q-89). Never edit
-- this file once it is released: fix a mistake with a new migration.
--
-- A caller who records a fact is answered with the fact recorded or restated, read with its
-- access, so the owner decided on 2026-11-28 that the answer is a read of its own kind,
-- record_fact. Migration 15 lists the kinds in a CHECK, which SQLite cannot change in place, so
-- the table is rebuilt as migration 11 rebuilt proposed_change: a new table with the wider rule,
-- every row copied unchanged, the old table dropped (no foreign key points at it, and a DROP
-- fires no trigger), the new one renamed, and its indexes and triggers made again as migration
-- 15 made them.
--
-- What the Postgres version of this migration will do differently:
--   * ALTER TABLE ... DROP CONSTRAINT and ADD CONSTRAINT in place of rebuilding the table.
--   * The types and triggers of migration 15's Postgres version.

CREATE TABLE read_record_rebuilt (
  id         TEXT PRIMARY KEY,
  namespace  TEXT NOT NULL,
  caller_id  TEXT REFERENCES caller (id),
  read_at    TEXT NOT NULL CHECK (read_at GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z'),
  kind       TEXT NOT NULL CHECK (kind IN ('recall', 'fact_history', 'list_proposals', 'record_fact', 'refused')),
  outcome    TEXT NOT NULL CHECK (length(outcome) > 0),
  fact_ids   TEXT NOT NULL CHECK (json_valid(fact_ids) AND json_type(fact_ids) = 'array'),
  -- A refused request has no caller, is unauthorized and returned nothing; every other read has a caller.
  CHECK ((kind = 'refused') = (caller_id IS NULL)),
  CHECK (kind <> 'refused' OR (outcome = 'unauthorized' AND fact_ids = '[]'))
) STRICT;

INSERT INTO read_record_rebuilt (id, namespace, caller_id, read_at, kind, outcome, fact_ids)
  SELECT id, namespace, caller_id, read_at, kind, outcome, fact_ids FROM read_record ORDER BY rowid;

DROP TABLE read_record;
ALTER TABLE read_record_rebuilt RENAME TO read_record;

CREATE INDEX read_record_by_time ON read_record (namespace, read_at);
CREATE INDEX read_record_by_caller ON read_record (namespace, caller_id, read_at);

CREATE TRIGGER read_record_never_updated BEFORE UPDATE ON read_record
BEGIN
  SELECT RAISE(ABORT, 'read records are never updated');
END;

CREATE TRIGGER read_record_never_deleted BEFORE DELETE ON read_record
BEGIN
  SELECT RAISE(ABORT, 'read records are never deleted');
END;
