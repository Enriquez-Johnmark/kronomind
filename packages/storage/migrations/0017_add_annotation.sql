-- Kronomind schema, seventeenth migration: annotations (FL-115, ADR 0036). Never edit this file
-- once it is released: fix a mistake with a new migration.
--
-- An annotation is a note linked to one fact that disputes or answers it without changing it:
-- a request to amend the fact, its denial, a statement of disagreement, or a rebuttal. Its text
-- is the content of its own source, so purge reaches it and leaves the annotation as a marker.
-- An annotation is written in a change set, with an audit entry on its fact, and is never
-- updated or deleted. The order of the kinds on a fact is checked by the operation that records
-- one, in core, as the single-value rule is checked by the store.
--
-- What the Postgres version of this migration will do differently:
--   * created_at: timestamptz in place of fixed-format text with a CHECK.
--   * Triggers: the same rules as PL/pgSQL triggers in place of RAISE(ABORT, ...).

CREATE TABLE annotation (
  id          TEXT PRIMARY KEY,
  namespace   TEXT NOT NULL,
  fact_id     TEXT NOT NULL REFERENCES fact (id),
  kind        TEXT NOT NULL CHECK (kind IN ('amendment_request', 'amendment_denial', 'statement_of_disagreement', 'rebuttal')),
  source_id   TEXT NOT NULL REFERENCES source (id),
  created_at  TEXT NOT NULL CHECK (created_at GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z')
) STRICT;

-- Every read finds the annotations of the facts it returns.
CREATE INDEX annotation_by_fact ON annotation (fact_id);

CREATE TRIGGER annotation_never_updated BEFORE UPDATE ON annotation
BEGIN
  SELECT RAISE(ABORT, 'annotations are never updated');
END;

CREATE TRIGGER annotation_never_deleted BEFORE DELETE ON annotation
BEGIN
  SELECT RAISE(ABORT, 'annotations are never deleted');
END;
