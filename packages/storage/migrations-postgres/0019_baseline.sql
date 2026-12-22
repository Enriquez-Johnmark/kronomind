-- Kronomind schema for Postgres, the baseline (FL-125, ADR 0039). Never edit this file once it is
-- released: fix a mistake with a new migration, numbered and named as in migrations/.
--
-- No Postgres database existed before this file, so it holds the whole schema that SQLite reaches
-- with migrations 0001 to 0019, translated as SCHEMA.md, "What differs in Postgres", says:
--   * Timestamps are timestamptz, written from Kronomind's text form and read back in it.
--   * Each table with rows of its own has `seq`, an identity, which orders ties as SQLite's rowid does.
--   * The vector is pgvector's `vector`, of no fixed size: the store refuses a vector of another
--     model or size before it writes, as in SQLite.
--   * The keyword lane reads `fact.statement_tsv`, generated from the statement with the 'simple'
--     configuration, and empty once the fact is purged, as FTS5's row is removed in SQLite.
--   * JSON is jsonb. Every rule a SQLite trigger keeps is a PL/pgSQL trigger here, with the same message.
--
-- A superuser creates the vector extension before this migration runs (ADR 0039, 3).

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'vector') THEN
    RAISE EXCEPTION 'The vector extension is not installed in this database. A superuser runs CREATE EXTENSION vector once, before Kronomind opens it.';
  END IF;
END
$$;

-- Refuses the change a trigger is on, with the message it is given.
CREATE FUNCTION kronomind_refuse() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '%', TG_ARGV[0];
END
$$;

CREATE TABLE entity (
  id          text PRIMARY KEY,
  seq         bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  namespace   text NOT NULL,
  type        text NOT NULL,
  name        text NOT NULL,
  name_key    text NOT NULL,
  created_at  timestamptz NOT NULL,
  UNIQUE (namespace, type, name_key)
);

CREATE TABLE source (
  id            text PRIMARY KEY,
  seq           bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  namespace     text NOT NULL,
  kind          text NOT NULL,
  locator       text,
  version       text,
  content       text,
  content_hash  text,
  observed_at   timestamptz NOT NULL,
  created_at    timestamptz NOT NULL,
  purged_at     timestamptz,
  access_label  text CHECK (access_label IS NULL OR length(access_label) > 0)
);

CREATE TABLE fact (
  id                     text PRIMARY KEY,
  seq                    bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  namespace              text NOT NULL,
  subject_entity_id      text NOT NULL REFERENCES entity (id),
  predicate              text NOT NULL,
  object_entity_id       text REFERENCES entity (id),
  object_value           text,
  object_unit            text CHECK (object_unit IS NULL OR (object_value IS NOT NULL AND length(object_unit) > 0)),
  statement              text NOT NULL,
  confidence             double precision NOT NULL CHECK (confidence >= 0 AND confidence <= 1),
  valid_from             timestamptz,
  valid_to               timestamptz,
  created_at             timestamptz NOT NULL,
  invalidated_at         timestamptz,
  superseded_by_fact_id  text REFERENCES fact (id),
  purged_at              timestamptz,
  statement_tsv          tsvector GENERATED ALWAYS AS (
    CASE WHEN purged_at IS NULL THEN to_tsvector('simple'::regconfig, statement) ELSE ''::tsvector END
  ) STORED,
  CHECK ((object_entity_id IS NULL) <> (object_value IS NULL)),
  CHECK (valid_from IS NULL OR valid_to IS NULL OR valid_from < valid_to),
  CHECK (invalidated_at IS NULL OR invalidated_at >= created_at),
  CHECK (superseded_by_fact_id IS NULL OR invalidated_at IS NOT NULL),
  CHECK (superseded_by_fact_id IS NULL OR superseded_by_fact_id <> id)
);

CREATE TABLE fact_source (
  fact_id    text NOT NULL REFERENCES fact (id),
  source_id  text NOT NULL REFERENCES source (id),
  PRIMARY KEY (fact_id, source_id)
);

CREATE TABLE fact_embedding (
  fact_id     text PRIMARY KEY REFERENCES fact (id),
  model       text NOT NULL,
  dimensions  integer NOT NULL,
  embedding   vector NOT NULL
);

CREATE TABLE audit_log (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  namespace     text NOT NULL,
  operation_id  text NOT NULL,
  operation     text NOT NULL,
  action        text NOT NULL,
  target_kind   text NOT NULL,
  target_id     text NOT NULL,
  trigger       text NOT NULL,
  reason_code   text NOT NULL,
  source_id     text REFERENCES source (id),
  detail        jsonb,
  occurred_at   timestamptz NOT NULL
);

CREATE TABLE fact_confidence (
  seq          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  fact_id      text NOT NULL REFERENCES fact (id),
  confidence   double precision NOT NULL CHECK (confidence >= 0 AND confidence <= 1),
  adjusted_at  timestamptz NOT NULL
);

CREATE TABLE feedback (
  id           text PRIMARY KEY,
  seq          bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  namespace    text NOT NULL,
  fact_id      text NOT NULL REFERENCES fact (id),
  signal       text NOT NULL,
  trigger      text NOT NULL,
  source_id    text REFERENCES source (id),
  recorded_at  timestamptz NOT NULL
);

CREATE TABLE entity_merge (
  id              text PRIMARY KEY,
  seq             bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  namespace       text NOT NULL,
  from_entity_id  text NOT NULL REFERENCES entity (id),
  into_entity_id  text NOT NULL REFERENCES entity (id),
  merged_at       timestamptz NOT NULL,
  undone_at       timestamptz,
  CHECK (from_entity_id <> into_entity_id),
  CHECK (undone_at IS NULL OR undone_at >= merged_at)
);

CREATE TABLE fact_usage (
  fact_id           text PRIMARY KEY REFERENCES fact (id),
  namespace         text NOT NULL,
  last_recalled_at  timestamptz NOT NULL,
  recall_count      integer NOT NULL CHECK (recall_count >= 1)
);

CREATE TABLE fact_usage_tracking (
  namespace   text PRIMARY KEY,
  started_at  timestamptz NOT NULL
);

CREATE TABLE fact_verification (
  id           text PRIMARY KEY,
  seq          bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  namespace    text NOT NULL,
  fact_id      text NOT NULL REFERENCES fact (id),
  outcome      text NOT NULL,
  method       text NOT NULL,
  verified_at  timestamptz NOT NULL
);

CREATE TABLE fact_archive (
  id             text PRIMARY KEY,
  seq            bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  namespace      text NOT NULL,
  fact_id        text NOT NULL REFERENCES fact (id),
  archived_at    timestamptz NOT NULL,
  unarchived_at  timestamptz,
  CHECK (unarchived_at IS NULL OR unarchived_at >= archived_at)
);

CREATE TABLE proposed_change (
  id              text PRIMARY KEY,
  seq             bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  namespace       text NOT NULL,
  stored_fact_id  text NOT NULL REFERENCES fact (id),
  kind            text NOT NULL CHECK (kind IN ('succession', 'correction', 'retraction')),
  changed_at      timestamptz,
  new_fact        jsonb,
  source_id       text NOT NULL REFERENCES source (id),
  reason_code     text NOT NULL,
  proposed_at     timestamptz NOT NULL,
  state           text NOT NULL CHECK (state IN ('pending', 'approved', 'rejected')),
  decided_at      timestamptz,
  CHECK ((kind = 'succession') = (changed_at IS NOT NULL)),
  CHECK (kind <> 'correction' OR new_fact IS NOT NULL),
  CHECK (kind <> 'retraction' OR new_fact IS NULL),
  CHECK ((state = 'pending') = (decided_at IS NULL)),
  CHECK (decided_at IS NULL OR decided_at >= proposed_at)
);

CREATE TABLE caller (
  id             text PRIMARY KEY,
  seq            bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  namespace      text NOT NULL,
  name           text NOT NULL CHECK (length(name) > 0),
  access_labels  jsonb NOT NULL CHECK (jsonb_typeof(access_labels) = 'array'),
  created_at     timestamptz NOT NULL,
  revoked_at     timestamptz,
  CHECK (revoked_at IS NULL OR revoked_at >= created_at)
);

CREATE TABLE caller_token (
  id          text PRIMARY KEY,
  seq         bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  caller_id   text NOT NULL REFERENCES caller (id),
  namespace   text NOT NULL,
  digest      text NOT NULL UNIQUE CHECK (digest ~ '^[0-9a-f]{64}$'),
  created_at  timestamptz NOT NULL,
  revoked_at  timestamptz,
  CHECK (revoked_at IS NULL OR revoked_at >= created_at)
);

CREATE TABLE read_record (
  id         text PRIMARY KEY,
  seq        bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  namespace  text NOT NULL,
  caller_id  text REFERENCES caller (id),
  read_at    timestamptz NOT NULL,
  kind       text NOT NULL CHECK (kind IN ('recall', 'fact_history', 'list_proposals', 'record_fact', 'refused')),
  outcome    text NOT NULL CHECK (length(outcome) > 0),
  fact_ids   jsonb NOT NULL CHECK (jsonb_typeof(fact_ids) = 'array'),
  -- A refused request has no caller, is unauthorized and returned nothing; every other read has a caller.
  CHECK ((kind = 'refused') = (caller_id IS NULL)),
  CHECK (kind <> 'refused' OR (outcome = 'unauthorized' AND fact_ids = '[]'::jsonb))
);

CREATE TABLE annotation (
  id          text PRIMARY KEY,
  seq         bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  namespace   text NOT NULL,
  fact_id     text NOT NULL REFERENCES fact (id),
  kind        text NOT NULL CHECK (kind IN ('amendment_request', 'amendment_denial', 'statement_of_disagreement', 'rebuttal')),
  source_id   text NOT NULL REFERENCES source (id),
  created_at  timestamptz NOT NULL
);

CREATE TABLE proposed_entity_merge (
  id              text PRIMARY KEY,
  seq             bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  namespace       text NOT NULL,
  from_entity_id  text NOT NULL REFERENCES entity (id),
  into_entity_id  text NOT NULL REFERENCES entity (id),
  reason_code     text NOT NULL,
  proposed_at     timestamptz NOT NULL,
  state           text NOT NULL CHECK (state IN ('pending', 'approved', 'rejected')),
  decided_at      timestamptz,
  CHECK (from_entity_id <> into_entity_id),
  CHECK ((state = 'pending') = (decided_at IS NULL)),
  CHECK (decided_at IS NULL OR decided_at >= proposed_at)
);

CREATE TABLE change_set_caller (
  operation_id  text PRIMARY KEY,
  namespace     text NOT NULL,
  caller_id     text NOT NULL REFERENCES caller (id)
);

CREATE INDEX fact_subject_predicate ON fact (namespace, subject_entity_id, predicate);
CREATE INDEX fact_object_entity ON fact (namespace, object_entity_id) WHERE object_entity_id IS NOT NULL;
CREATE INDEX fact_superseded_by ON fact (superseded_by_fact_id) WHERE superseded_by_fact_id IS NOT NULL;
CREATE INDEX fact_statement_tsv ON fact USING gin (statement_tsv);
CREATE INDEX fact_source_by_source ON fact_source (source_id);
CREATE INDEX audit_log_target ON audit_log (namespace, target_kind, target_id);
CREATE INDEX fact_confidence_by_fact ON fact_confidence (fact_id, adjusted_at);
CREATE INDEX feedback_by_fact ON feedback (namespace, fact_id, recorded_at);
CREATE UNIQUE INDEX entity_merge_one_in_force ON entity_merge (from_entity_id) WHERE undone_at IS NULL;
CREATE INDEX entity_merge_into ON entity_merge (namespace, into_entity_id) WHERE undone_at IS NULL;
CREATE INDEX fact_verification_by_fact ON fact_verification (fact_id, verified_at);
CREATE UNIQUE INDEX fact_archive_in_force ON fact_archive (fact_id) WHERE unarchived_at IS NULL;
CREATE INDEX proposed_change_pending ON proposed_change (namespace, proposed_at) WHERE state = 'pending';
CREATE INDEX read_record_by_time ON read_record (namespace, read_at);
CREATE INDEX read_record_by_caller ON read_record (namespace, caller_id, read_at);
CREATE INDEX annotation_by_fact ON annotation (fact_id);
CREATE INDEX proposed_entity_merge_by_namespace ON proposed_entity_merge (namespace, proposed_at);

-- Rows that are never changed and never removed.
CREATE TRIGGER entity_never_deleted BEFORE DELETE ON entity FOR EACH ROW EXECUTE FUNCTION kronomind_refuse('entities are never deleted');
CREATE TRIGGER entity_never_updated BEFORE UPDATE ON entity FOR EACH ROW EXECUTE FUNCTION kronomind_refuse('entities are never changed');
CREATE TRIGGER source_never_deleted BEFORE DELETE ON source FOR EACH ROW EXECUTE FUNCTION kronomind_refuse('sources are never deleted');
CREATE TRIGGER fact_never_deleted BEFORE DELETE ON fact FOR EACH ROW EXECUTE FUNCTION kronomind_refuse('facts are never deleted');
CREATE TRIGGER fact_source_never_deleted BEFORE DELETE ON fact_source FOR EACH ROW EXECUTE FUNCTION kronomind_refuse('a fact keeps its sources');
CREATE TRIGGER fact_source_never_updated BEFORE UPDATE ON fact_source FOR EACH ROW EXECUTE FUNCTION kronomind_refuse('a fact keeps its sources');
CREATE TRIGGER audit_log_never_deleted BEFORE DELETE ON audit_log FOR EACH ROW EXECUTE FUNCTION kronomind_refuse('audit entries are never deleted');
CREATE TRIGGER audit_log_never_updated BEFORE UPDATE ON audit_log FOR EACH ROW EXECUTE FUNCTION kronomind_refuse('audit entries are never changed');
CREATE TRIGGER fact_confidence_never_deleted BEFORE DELETE ON fact_confidence FOR EACH ROW EXECUTE FUNCTION kronomind_refuse('confidence adjustments are never deleted');
CREATE TRIGGER fact_confidence_never_updated BEFORE UPDATE ON fact_confidence FOR EACH ROW EXECUTE FUNCTION kronomind_refuse('confidence adjustments are never changed');
CREATE TRIGGER feedback_never_deleted BEFORE DELETE ON feedback FOR EACH ROW EXECUTE FUNCTION kronomind_refuse('feedback is never deleted');
CREATE TRIGGER feedback_never_updated BEFORE UPDATE ON feedback FOR EACH ROW EXECUTE FUNCTION kronomind_refuse('feedback is never changed');
CREATE TRIGGER entity_merge_never_deleted BEFORE DELETE ON entity_merge FOR EACH ROW EXECUTE FUNCTION kronomind_refuse('entity merges are never deleted');
CREATE TRIGGER fact_verification_never_deleted BEFORE DELETE ON fact_verification FOR EACH ROW EXECUTE FUNCTION kronomind_refuse('verifications are never deleted');
CREATE TRIGGER fact_verification_never_updated BEFORE UPDATE ON fact_verification FOR EACH ROW EXECUTE FUNCTION kronomind_refuse('verifications are never changed');
CREATE TRIGGER fact_archive_never_deleted BEFORE DELETE ON fact_archive FOR EACH ROW EXECUTE FUNCTION kronomind_refuse('archivings are never deleted');
CREATE TRIGGER proposed_change_never_deleted BEFORE DELETE ON proposed_change FOR EACH ROW EXECUTE FUNCTION kronomind_refuse('proposed changes are never deleted');
CREATE TRIGGER caller_never_deleted BEFORE DELETE ON caller FOR EACH ROW EXECUTE FUNCTION kronomind_refuse('callers are never deleted');
CREATE TRIGGER caller_token_never_deleted BEFORE DELETE ON caller_token FOR EACH ROW EXECUTE FUNCTION kronomind_refuse('caller tokens are never deleted');
CREATE TRIGGER read_record_never_updated BEFORE UPDATE ON read_record FOR EACH ROW EXECUTE FUNCTION kronomind_refuse('read records are never updated');
CREATE TRIGGER read_record_never_deleted BEFORE DELETE ON read_record FOR EACH ROW EXECUTE FUNCTION kronomind_refuse('read records are never deleted');
CREATE TRIGGER annotation_never_updated BEFORE UPDATE ON annotation FOR EACH ROW EXECUTE FUNCTION kronomind_refuse('annotations are never updated');
CREATE TRIGGER annotation_never_deleted BEFORE DELETE ON annotation FOR EACH ROW EXECUTE FUNCTION kronomind_refuse('annotations are never deleted');
CREATE TRIGGER proposed_entity_merge_never_deleted BEFORE DELETE ON proposed_entity_merge FOR EACH ROW EXECUTE FUNCTION kronomind_refuse('merge proposals are never deleted');
CREATE TRIGGER change_set_caller_never_updated BEFORE UPDATE ON change_set_caller FOR EACH ROW EXECUTE FUNCTION kronomind_refuse('the caller of a change set is never changed');
CREATE TRIGGER change_set_caller_never_deleted BEFORE DELETE ON change_set_caller FOR EACH ROW EXECUTE FUNCTION kronomind_refuse('the caller of a change set is never deleted');

-- A fact changes only by being invalidated once, or purged once.
CREATE TRIGGER fact_changes_only_by_invalidation_or_purge BEFORE UPDATE ON fact FOR EACH ROW
WHEN (NOT (
      NEW.seq IS NOT DISTINCT FROM OLD.seq
  AND NEW.id IS NOT DISTINCT FROM OLD.id
  AND NEW.namespace IS NOT DISTINCT FROM OLD.namespace
  AND NEW.subject_entity_id IS NOT DISTINCT FROM OLD.subject_entity_id
  AND NEW.predicate IS NOT DISTINCT FROM OLD.predicate
  AND NEW.object_entity_id IS NOT DISTINCT FROM OLD.object_entity_id
  AND NEW.confidence IS NOT DISTINCT FROM OLD.confidence
  AND NEW.valid_from IS NOT DISTINCT FROM OLD.valid_from
  AND NEW.valid_to IS NOT DISTINCT FROM OLD.valid_to
  AND NEW.created_at IS NOT DISTINCT FROM OLD.created_at
  AND (
        -- An invalidation: once, and nothing else changes.
        (    OLD.invalidated_at IS NULL AND NEW.invalidated_at IS NOT NULL
         AND NEW.statement IS NOT DISTINCT FROM OLD.statement
         AND NEW.object_value IS NOT DISTINCT FROM OLD.object_value
         AND NEW.object_unit IS NOT DISTINCT FROM OLD.object_unit
         AND NEW.purged_at IS NOT DISTINCT FROM OLD.purged_at)
        -- A purge: once, the text becomes the marker, the unit is cleared, and nothing else changes.
     OR (    OLD.purged_at IS NULL AND NEW.purged_at IS NOT NULL
         AND NEW.statement = '[purged]'
         AND NEW.object_value IS NOT DISTINCT FROM (CASE WHEN OLD.object_value IS NULL THEN NULL ELSE '[purged]' END)
         AND NEW.object_unit IS NULL
         AND NEW.invalidated_at IS NOT DISTINCT FROM OLD.invalidated_at
         AND NEW.superseded_by_fact_id IS NOT DISTINCT FROM OLD.superseded_by_fact_id)
  )
))
EXECUTE FUNCTION kronomind_refuse('a fact changes only by being invalidated once, or purged once');

-- A fact is superseded only by a fact in its own namespace.
CREATE FUNCTION fact_superseded_within_namespace() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM fact AS replacement
    WHERE replacement.id = NEW.superseded_by_fact_id AND replacement.namespace = NEW.namespace
  ) THEN
    RAISE EXCEPTION 'a fact is superseded only by a fact in its own namespace';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER fact_superseded_within_namespace BEFORE UPDATE OF superseded_by_fact_id ON fact FOR EACH ROW
WHEN (NEW.superseded_by_fact_id IS NOT NULL)
EXECUTE FUNCTION fact_superseded_within_namespace();

-- A vector is removed only when its fact is purged.
CREATE FUNCTION fact_embedding_removed_only_by_purge() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM fact f WHERE f.id = OLD.fact_id AND f.purged_at IS NOT NULL) THEN
    RAISE EXCEPTION 'a vector is removed only when its fact is purged';
  END IF;
  RETURN OLD;
END
$$;
CREATE TRIGGER fact_embedding_removed_only_by_purge BEFORE DELETE ON fact_embedding FOR EACH ROW
EXECUTE FUNCTION fact_embedding_removed_only_by_purge();

-- A source changes only by being purged once.
CREATE TRIGGER source_changes_only_by_purge BEFORE UPDATE ON source FOR EACH ROW
WHEN (NOT (
      OLD.purged_at IS NULL AND NEW.purged_at IS NOT NULL
  AND NEW.content IS NOT DISTINCT FROM (CASE WHEN OLD.content IS NULL THEN NULL ELSE '[purged]' END)
  AND NEW.content_hash IS NULL AND NEW.locator IS NULL
  AND NEW.seq IS NOT DISTINCT FROM OLD.seq
  AND NEW.id IS NOT DISTINCT FROM OLD.id
  AND NEW.namespace IS NOT DISTINCT FROM OLD.namespace
  AND NEW.kind IS NOT DISTINCT FROM OLD.kind
  AND NEW.version IS NOT DISTINCT FROM OLD.version
  AND NEW.observed_at IS NOT DISTINCT FROM OLD.observed_at
  AND NEW.created_at IS NOT DISTINCT FROM OLD.created_at
  AND NEW.access_label IS NOT DISTINCT FROM OLD.access_label
))
EXECUTE FUNCTION kronomind_refuse('a source changes only by being purged once');

-- A merge changes only by being undone once.
CREATE TRIGGER entity_merge_changes_only_by_undo BEFORE UPDATE ON entity_merge FOR EACH ROW
WHEN (NOT (
      OLD.undone_at IS NULL AND NEW.undone_at IS NOT NULL
  AND NEW.seq IS NOT DISTINCT FROM OLD.seq
  AND NEW.id IS NOT DISTINCT FROM OLD.id
  AND NEW.namespace IS NOT DISTINCT FROM OLD.namespace
  AND NEW.from_entity_id IS NOT DISTINCT FROM OLD.from_entity_id
  AND NEW.into_entity_id IS NOT DISTINCT FROM OLD.into_entity_id
  AND NEW.merged_at IS NOT DISTINCT FROM OLD.merged_at
))
EXECUTE FUNCTION kronomind_refuse('a merge changes only by being undone once');

-- An archiving changes only by setting unarchived_at once.
CREATE TRIGGER fact_archive_changes_only_by_unarchiving BEFORE UPDATE ON fact_archive FOR EACH ROW
WHEN (   OLD.unarchived_at IS NOT NULL
      OR NEW.unarchived_at IS NULL
      OR NEW.id IS DISTINCT FROM OLD.id
      OR NEW.namespace IS DISTINCT FROM OLD.namespace
      OR NEW.fact_id IS DISTINCT FROM OLD.fact_id
      OR NEW.archived_at IS DISTINCT FROM OLD.archived_at)
EXECUTE FUNCTION kronomind_refuse('an archiving changes only by setting unarchived_at once');

-- A proposed change changes only by being decided once, or purged with its source.
CREATE FUNCTION proposed_change_changes_only_by_decision_or_purge() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT (
        NEW.seq IS NOT DISTINCT FROM OLD.seq
    AND NEW.id IS NOT DISTINCT FROM OLD.id
    AND NEW.namespace IS NOT DISTINCT FROM OLD.namespace
    AND NEW.stored_fact_id IS NOT DISTINCT FROM OLD.stored_fact_id
    AND NEW.kind IS NOT DISTINCT FROM OLD.kind
    AND NEW.changed_at IS NOT DISTINCT FROM OLD.changed_at
    AND NEW.source_id IS NOT DISTINCT FROM OLD.source_id
    AND NEW.reason_code IS NOT DISTINCT FROM OLD.reason_code
    AND NEW.proposed_at IS NOT DISTINCT FROM OLD.proposed_at
    AND (
          (    OLD.state = 'pending' AND NEW.state IN ('approved', 'rejected') AND NEW.decided_at IS NOT NULL
           AND NEW.new_fact IS NOT DISTINCT FROM OLD.new_fact)
       OR (    NEW.state IS NOT DISTINCT FROM OLD.state AND NEW.decided_at IS NOT DISTINCT FROM OLD.decided_at
           AND OLD.new_fact IS NOT NULL
           AND EXISTS (SELECT 1 FROM source s WHERE s.id = OLD.source_id AND s.purged_at IS NOT NULL)
           AND NEW.new_fact -> 'fact' ->> 'statement' = '[purged]')
    )
  ) THEN
    RAISE EXCEPTION 'a proposed change changes only by being decided once, or purged with its source';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER proposed_change_changes_only_by_decision_or_purge BEFORE UPDATE ON proposed_change FOR EACH ROW
EXECUTE FUNCTION proposed_change_changes_only_by_decision_or_purge();

-- A caller, and a caller's token, change only by being revoked once.
CREATE TRIGGER caller_changes_only_by_revocation BEFORE UPDATE ON caller FOR EACH ROW
WHEN (NOT (
      OLD.revoked_at IS NULL AND NEW.revoked_at IS NOT NULL
  AND NEW.seq IS NOT DISTINCT FROM OLD.seq AND NEW.id IS NOT DISTINCT FROM OLD.id
  AND NEW.namespace IS NOT DISTINCT FROM OLD.namespace AND NEW.name IS NOT DISTINCT FROM OLD.name
  AND NEW.access_labels IS NOT DISTINCT FROM OLD.access_labels AND NEW.created_at IS NOT DISTINCT FROM OLD.created_at
))
EXECUTE FUNCTION kronomind_refuse('a caller changes only by being revoked once');
CREATE TRIGGER caller_token_changes_only_by_revocation BEFORE UPDATE ON caller_token FOR EACH ROW
WHEN (NOT (
      OLD.revoked_at IS NULL AND NEW.revoked_at IS NOT NULL
  AND NEW.seq IS NOT DISTINCT FROM OLD.seq AND NEW.id IS NOT DISTINCT FROM OLD.id
  AND NEW.caller_id IS NOT DISTINCT FROM OLD.caller_id AND NEW.namespace IS NOT DISTINCT FROM OLD.namespace
  AND NEW.digest IS NOT DISTINCT FROM OLD.digest AND NEW.created_at IS NOT DISTINCT FROM OLD.created_at
))
EXECUTE FUNCTION kronomind_refuse('a caller token changes only by being revoked once');

-- A merge proposal changes only by being decided once.
CREATE TRIGGER proposed_entity_merge_decided_once BEFORE UPDATE ON proposed_entity_merge FOR EACH ROW
WHEN (NOT (
      OLD.state = 'pending' AND NEW.state IN ('approved', 'rejected') AND NEW.decided_at IS NOT NULL
  AND NEW.seq IS NOT DISTINCT FROM OLD.seq
  AND NEW.id IS NOT DISTINCT FROM OLD.id
  AND NEW.namespace IS NOT DISTINCT FROM OLD.namespace
  AND NEW.from_entity_id IS NOT DISTINCT FROM OLD.from_entity_id
  AND NEW.into_entity_id IS NOT DISTINCT FROM OLD.into_entity_id
  AND NEW.reason_code IS NOT DISTINCT FROM OLD.reason_code
  AND NEW.proposed_at IS NOT DISTINCT FROM OLD.proposed_at
))
EXECUTE FUNCTION kronomind_refuse('a merge proposal changes only by being decided once');
