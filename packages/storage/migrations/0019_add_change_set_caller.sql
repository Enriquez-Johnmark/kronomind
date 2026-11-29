-- Kronomind schema, nineteenth migration: the caller of a change set (FL-120, ADR 0038). Never
-- edit this file once it is released: fix a mistake with a new migration.
--
-- One row per change set made for a caller: the operation identifier its audit entries share,
-- its namespace and the caller. A change set with no caller writes no row, and the entries of
-- every change set committed before this migration have none. The commit writes the row in the
-- same transaction as the entries, after checking that the caller is one of the namespace. It
-- holds no text, so purge never reaches it, and it is never updated or deleted.
--
-- What the Postgres version of this migration will do differently:
--   * Triggers: the same rules as PL/pgSQL triggers in place of RAISE(ABORT, ...).

CREATE TABLE change_set_caller (
  operation_id  TEXT PRIMARY KEY,
  namespace     TEXT NOT NULL,
  caller_id     TEXT NOT NULL REFERENCES caller (id)
) STRICT;

CREATE TRIGGER change_set_caller_never_updated BEFORE UPDATE ON change_set_caller
BEGIN
  SELECT RAISE(ABORT, 'the caller of a change set is never changed');
END;

CREATE TRIGGER change_set_caller_never_deleted BEFORE DELETE ON change_set_caller
BEGIN
  SELECT RAISE(ABORT, 'the caller of a change set is never deleted');
END;
