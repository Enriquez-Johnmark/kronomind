-- Kronomind schema, thirteenth migration: callers and their tokens (FL-106, ADR 0030). Never edit
-- this file once it is released: fix a mistake with a new migration.
--
-- A caller is a person or a program that uses memory through the API, in one namespace (ADR
-- 0011), with the access labels it was created with (ADR 0031). A token is kept only as the
-- SHA-256 digest of the token, so a copy of this file holds no working token. Callers and tokens
-- are not memory: they are written outside a change set, with no audit entry. Neither is ever
-- deleted, and the one change to either is its revocation, once.
--
-- What the Postgres version of this migration will do differently:
--   * created_at, revoked_at: timestamptz in place of fixed-format text with a CHECK.
--   * access_labels: text[] in place of JSON text.
--   * Triggers: the same rules as PL/pgSQL triggers in place of RAISE(ABORT, ...).

CREATE TABLE caller (
  id             TEXT PRIMARY KEY,
  namespace      TEXT NOT NULL,
  name           TEXT NOT NULL CHECK (length(name) > 0),
  access_labels  TEXT NOT NULL CHECK (json_valid(access_labels) AND json_type(access_labels) = 'array'),
  created_at     TEXT NOT NULL CHECK (created_at GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z'),
  revoked_at     TEXT CHECK (revoked_at IS NULL OR revoked_at GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z'),
  CHECK (revoked_at IS NULL OR revoked_at >= created_at)
) STRICT;

CREATE TABLE caller_token (
  id          TEXT PRIMARY KEY,
  caller_id   TEXT NOT NULL REFERENCES caller (id),
  namespace   TEXT NOT NULL,
  digest      TEXT NOT NULL UNIQUE CHECK (length(digest) = 64 AND digest NOT GLOB '*[^0-9a-f]*'),
  created_at  TEXT NOT NULL CHECK (created_at GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z'),
  revoked_at  TEXT CHECK (revoked_at IS NULL OR revoked_at GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z'),
  CHECK (revoked_at IS NULL OR revoked_at >= created_at)
) STRICT;

CREATE TRIGGER caller_never_deleted BEFORE DELETE ON caller
BEGIN
  SELECT RAISE(ABORT, 'callers are never deleted');
END;

CREATE TRIGGER caller_changes_only_by_revocation BEFORE UPDATE ON caller
WHEN NOT (
      OLD.revoked_at IS NULL AND NEW.revoked_at IS NOT NULL
  AND NEW.rowid IS OLD.rowid AND NEW.id IS OLD.id AND NEW.namespace IS OLD.namespace
  AND NEW.name IS OLD.name AND NEW.access_labels IS OLD.access_labels AND NEW.created_at IS OLD.created_at
)
BEGIN
  SELECT RAISE(ABORT, 'a caller changes only by being revoked once');
END;

CREATE TRIGGER caller_token_never_deleted BEFORE DELETE ON caller_token
BEGIN
  SELECT RAISE(ABORT, 'caller tokens are never deleted');
END;

CREATE TRIGGER caller_token_changes_only_by_revocation BEFORE UPDATE ON caller_token
WHEN NOT (
      OLD.revoked_at IS NULL AND NEW.revoked_at IS NOT NULL
  AND NEW.rowid IS OLD.rowid AND NEW.id IS OLD.id AND NEW.caller_id IS OLD.caller_id
  AND NEW.namespace IS OLD.namespace AND NEW.digest IS OLD.digest AND NEW.created_at IS OLD.created_at
)
BEGIN
  SELECT RAISE(ABORT, 'a caller token changes only by being revoked once');
END;
