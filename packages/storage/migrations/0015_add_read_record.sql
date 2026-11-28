-- Kronomind schema, fifteenth migration: the read log (FL-109, ADR 0032). Never edit this file
-- once it is released: fix a mistake with a new migration.
--
-- One row per read by a caller of the API, and per request refused for its token (ADR 0033): the
-- namespace, the caller, when, the kind of read, how it ended, and the identifiers of the facts
-- it returned, as a JSON array. It holds no query text and no fact text, so purge never reaches
-- it. A read with no caller writes nothing. Read records are not memory: they are written
-- outside a change set, with no audit entry, and are never updated or deleted.
--
-- What the Postgres version of this migration will do differently:
--   * read_at: timestamptz in place of fixed-format text with a CHECK.
--   * fact_ids: text[] in place of JSON text, with a GIN index if listing by fact needs one.
--   * Triggers: the same rules as PL/pgSQL triggers in place of RAISE(ABORT, ...).

CREATE TABLE read_record (
  id         TEXT PRIMARY KEY,
  namespace  TEXT NOT NULL,
  caller_id  TEXT REFERENCES caller (id),
  read_at    TEXT NOT NULL CHECK (read_at GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z'),
  kind       TEXT NOT NULL CHECK (kind IN ('recall', 'fact_history', 'list_proposals', 'refused')),
  outcome    TEXT NOT NULL CHECK (length(outcome) > 0),
  fact_ids   TEXT NOT NULL CHECK (json_valid(fact_ids) AND json_type(fact_ids) = 'array'),
  -- A refused request has no caller, is unauthorized and returned nothing; every other read has a caller.
  CHECK ((kind = 'refused') = (caller_id IS NULL)),
  CHECK (kind <> 'refused' OR (outcome = 'unauthorized' AND fact_ids = '[]'))
) STRICT;

-- Newest first, in a namespace and for one caller.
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
