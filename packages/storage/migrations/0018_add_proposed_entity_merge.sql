-- Kronomind schema, eighteenth migration: merge proposals (FL-117, ADR 0037). Never edit this
-- file once it is released: fix a mistake with a new migration.
--
-- Under the correction policy human_approval, the duplicate entity job stores the merge of two
-- entities for a person to decide, instead of merging them. A proposal names the entity to merge
-- and the one it would be merged into, the reason, when it was proposed, and its state. It is
-- decided once, by a person; approving it is committed with the merge itself. It is never deleted,
-- and the one change to it is its decision. It holds no text, so purge never reaches it.
--
-- What the Postgres version of this migration will do differently:
--   * proposed_at, decided_at: timestamptz in place of fixed-format text with a CHECK.
--   * Triggers: the same rules as PL/pgSQL triggers in place of RAISE(ABORT, ...).

CREATE TABLE proposed_entity_merge (
  id              TEXT PRIMARY KEY,
  namespace       TEXT NOT NULL,
  from_entity_id  TEXT NOT NULL REFERENCES entity (id),
  into_entity_id  TEXT NOT NULL REFERENCES entity (id),
  reason_code     TEXT NOT NULL,
  proposed_at     TEXT NOT NULL CHECK (proposed_at GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z'),
  state           TEXT NOT NULL CHECK (state IN ('pending', 'approved', 'rejected')),
  decided_at      TEXT CHECK (decided_at IS NULL OR decided_at GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z'),
  CHECK (from_entity_id <> into_entity_id),
  CHECK ((state = 'pending') = (decided_at IS NULL)),
  CHECK (decided_at IS NULL OR decided_at >= proposed_at)
) STRICT;

-- The job reads every proposal of a namespace, to propose no pair twice.
CREATE INDEX proposed_entity_merge_by_namespace ON proposed_entity_merge (namespace, proposed_at);

CREATE TRIGGER proposed_entity_merge_never_deleted BEFORE DELETE ON proposed_entity_merge
BEGIN
  SELECT RAISE(ABORT, 'merge proposals are never deleted');
END;

CREATE TRIGGER proposed_entity_merge_decided_once BEFORE UPDATE ON proposed_entity_merge
WHEN NOT (
      OLD.state = 'pending' AND NEW.state IN ('approved', 'rejected') AND NEW.decided_at IS NOT NULL
  AND NEW.rowid IS OLD.rowid
  AND NEW.id IS OLD.id
  AND NEW.namespace IS OLD.namespace
  AND NEW.from_entity_id IS OLD.from_entity_id
  AND NEW.into_entity_id IS OLD.into_entity_id
  AND NEW.reason_code IS OLD.reason_code
  AND NEW.proposed_at IS OLD.proposed_at
)
BEGIN
  SELECT RAISE(ABORT, 'a merge proposal changes only by being decided once');
END;
