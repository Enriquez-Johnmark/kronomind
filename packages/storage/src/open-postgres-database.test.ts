// FL-125, ADR 0039: opening a Postgres database in a schema, its migrations, and the triggers of
// the baseline. Run only when KRONOMIND_TEST_POSTGRES_URL names a database.
import { afterEach, describe, expect, it } from 'vitest';
import { openPostgresDatabase } from './open-postgres-database.ts';
import {
  dropTestSchemas,
  nextTestSchema,
  POSTGRES_TEST_URL,
  queryTestDatabase,
} from './postgres-test-database.ts';

const MODEL = { embeddingModel: 'fixture-model', embeddingDimensions: 4 } as const;
const opened: { close: () => Promise<void> }[] = [];

afterEach(async () => {
  for (const database of opened.splice(0)) await database.close();
  await dropTestSchemas();
});

async function open(schema: string, model: { embeddingModel: string; embeddingDimensions: number } = MODEL) {
  const result = await openPostgresDatabase({ connectionString: POSTGRES_TEST_URL ?? '', schema, ...model });
  if (result.ok) opened.push(result.value);
  return result;
}

async function openOrThrow(schema: string) {
  const result = await open(schema);
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

/** One invented row in each table a trigger guards, inserted with SQL. */
const FIXTURE = `
  INSERT INTO entity (id, namespace, type, name, name_key, created_at)
    VALUES ('e-1', 'repo:example', 'repository', 'shop-api', 'shop-api', '2026-06-01T00:00:00.000Z');
  INSERT INTO source (id, namespace, kind, content, observed_at, created_at)
    VALUES ('s-1', 'repo:example', 'agent_note', 'A note.', '2026-06-01T00:00:00.000Z', '2026-06-01T00:00:00.000Z');
  INSERT INTO fact (id, namespace, subject_entity_id, predicate, object_value, statement, confidence, created_at)
    VALUES ('f-1', 'repo:example', 'e-1', 'deploys_to', 'Fly.io', 'shop-api is deployed to Fly.io.', 1, '2026-06-01T00:00:00.000Z');
  INSERT INTO fact_source (fact_id, source_id) VALUES ('f-1', 's-1');
  INSERT INTO fact_embedding (fact_id, model, dimensions, embedding) VALUES ('f-1', 'fixture-model', 4, '[1,0,0,0]');
  INSERT INTO audit_log (namespace, operation_id, operation, action, target_kind, target_id, trigger, reason_code, occurred_at)
    VALUES ('repo:example', 'op-1', 'remember', 'fact.recorded', 'fact', 'f-1', 'agent', 'stated', '2026-06-01T00:00:00.000Z');
  INSERT INTO entity (id, namespace, type, name, name_key, created_at)
    VALUES ('e-2', 'repo:example', 'repository', 'shop-web', 'shop-web', '2026-06-01T00:00:00.000Z');
  INSERT INTO fact_confidence (fact_id, confidence, adjusted_at) VALUES ('f-1', 0.5, '2026-06-02T00:00:00.000Z');
  INSERT INTO feedback (id, namespace, fact_id, signal, trigger, recorded_at)
    VALUES ('fb-1', 'repo:example', 'f-1', 'right', 'agent', '2026-06-02T00:00:00.000Z');
  INSERT INTO entity_merge (id, namespace, from_entity_id, into_entity_id, merged_at)
    VALUES ('m-1', 'repo:example', 'e-2', 'e-1', '2026-06-02T00:00:00.000Z');
  INSERT INTO fact_verification (id, namespace, fact_id, outcome, method, verified_at)
    VALUES ('v-1', 'repo:example', 'f-1', 'confirmed', 'deterministic', '2026-06-02T00:00:00.000Z');
  INSERT INTO fact_archive (id, namespace, fact_id, archived_at)
    VALUES ('ar-1', 'repo:example', 'f-1', '2026-06-02T00:00:00.000Z');
  INSERT INTO proposed_change (id, namespace, stored_fact_id, kind, source_id, reason_code, proposed_at, state)
    VALUES ('p-1', 'repo:example', 'f-1', 'retraction', 's-1', 'reported_wrong', '2026-06-02T00:00:00.000Z', 'pending');
  INSERT INTO caller (id, namespace, name, access_labels, created_at)
    VALUES ('c-1', 'repo:example', 'Invented caller', '[]', '2026-06-01T00:00:00.000Z');
  INSERT INTO caller_token (id, caller_id, namespace, digest, created_at)
    VALUES ('t-1', 'c-1', 'repo:example', repeat('a', 64), '2026-06-01T00:00:00.000Z');
  INSERT INTO read_record (id, namespace, caller_id, read_at, kind, outcome, fact_ids)
    VALUES ('r-1', 'repo:example', 'c-1', '2026-06-02T00:00:00.000Z', 'recall', 'ok', '["f-1"]');
  INSERT INTO annotation (id, namespace, fact_id, kind, source_id, created_at)
    VALUES ('a-1', 'repo:example', 'f-1', 'amendment_request', 's-1', '2026-06-02T00:00:00.000Z');
  INSERT INTO proposed_entity_merge (id, namespace, from_entity_id, into_entity_id, reason_code, proposed_at, state)
    VALUES ('mp-1', 'repo:example', 'e-2', 'e-1', 'same_entity', '2026-06-02T00:00:00.000Z', 'pending');
  INSERT INTO change_set_caller (operation_id, namespace, caller_id) VALUES ('op-1', 'repo:example', 'c-1');
`;

describe.skipIf(POSTGRES_TEST_URL === null)('openPostgresDatabase', () => {
  it('applies the baseline and every later migration to a new schema, and nothing when it is opened again', async () => {
    const schema = nextTestSchema();

    const first = await openOrThrow(schema);
    const second = await openOrThrow(schema);
    const recorded = await queryTestDatabase(
      `SELECT number, name FROM "${schema}".schema_migration ORDER BY number`,
    );

    expect(first.applied).toEqual([
      '0019_baseline.sql',
      '0020_add_caller_can_approve.sql',
      '0021_purge_entity.sql',
    ]);
    expect(second.applied).toEqual([]);
    expect(recorded.rows).toEqual([
      { number: 19, name: 'baseline' },
      { number: 20, name: 'add_caller_can_approve' },
      { number: 21, name: 'purge_entity' },
    ]);
  });

  it('brings one new schema up to date when two stores open it at once', async () => {
    const schema = nextTestSchema();

    const both = await Promise.all([open(schema), open(schema)]);

    expect(both.map((result) => result.ok)).toEqual([true, true]);
    expect(both.flatMap((result) => (result.ok ? result.value.applied : []))).toEqual([
      '0019_baseline.sql',
      '0020_add_caller_can_approve.sql',
      '0021_purge_entity.sql',
    ]);
  });

  it('refuses a schema name that is not a plain lower-case identifier', async () => {
    const refused = await open('robert"; DROP TABLE fact; --');

    expect(refused.ok ? null : refused.error.code).toBe('invalid_input');
  });

  it('refuses a schema whose recorded migration was changed after it was applied', async () => {
    const schema = nextTestSchema();
    await (await openOrThrow(schema)).close();
    opened.splice(0);
    await queryTestDatabase(`UPDATE "${schema}".schema_migration SET sha256 = 'changed' WHERE number = 19`);

    const refused = await open(schema);

    expect(refused.ok ? null : refused.error.code).toBe('storage_failed');
  });

  it('refuses a schema that holds vectors of another embedding model', async () => {
    const schema = nextTestSchema();
    await openOrThrow(schema);
    await queryTestDatabase(`SET search_path = "${schema}", public; ${FIXTURE}`);

    const refused = await open(schema, { embeddingModel: 'other-model', embeddingDimensions: 4 });

    expect(refused.ok ? null : refused.error.code).toBe('embedding_model_mismatch');
  });

  it.each([
    ['DELETE FROM entity', 'entities are never deleted'],
    ["UPDATE entity SET name = 'other'", 'an entity changes only by being purged once'],
    ['DELETE FROM source', 'sources are never deleted'],
    ["UPDATE source SET kind = 'file'", 'a source changes only by being purged once'],
    ['DELETE FROM fact', 'facts are never deleted'],
    [
      "UPDATE fact SET statement = 'Edited.'",
      'a fact changes only by being invalidated once, or purged once',
    ],
    [
      "UPDATE fact SET invalidated_at = '2026-06-02T00:00:00.000Z', statement = 'Edited.'",
      'a fact changes only by being invalidated once, or purged once',
    ],
    ['DELETE FROM fact_source', 'a fact keeps its sources'],
    ['DELETE FROM fact_embedding', 'a vector is removed only when its fact is purged'],
    ['DELETE FROM audit_log', 'audit entries are never deleted'],
    ["UPDATE audit_log SET action = 'fact.invalidated'", 'audit entries are never changed'],
    ['DELETE FROM fact_confidence', 'confidence adjustments are never deleted'],
    ['UPDATE fact_confidence SET confidence = 0.4', 'confidence adjustments are never changed'],
    ['DELETE FROM feedback', 'feedback is never deleted'],
    ["UPDATE feedback SET signal = 'wrong'", 'feedback is never changed'],
    ['DELETE FROM entity_merge', 'entity merges are never deleted'],
    ["UPDATE entity_merge SET into_entity_id = 'e-2'", 'a merge changes only by being undone once'],
    ['DELETE FROM fact_verification', 'verifications are never deleted'],
    ["UPDATE fact_verification SET outcome = 'contradicted'", 'verifications are never changed'],
    ['DELETE FROM fact_archive', 'archivings are never deleted'],
    [
      "UPDATE fact_archive SET archived_at = '2026-06-03T00:00:00.000Z'",
      'an archiving changes only by setting unarchived_at once',
    ],
    ['DELETE FROM proposed_change', 'proposed changes are never deleted'],
    [
      "UPDATE proposed_change SET reason_code = 'requested'",
      'a proposed change changes only by being decided once, or purged with its source',
    ],
    ['DELETE FROM caller', 'callers are never deleted'],
    ["UPDATE caller SET name = 'Other'", 'a caller changes only by being revoked once'],
    ['UPDATE caller SET can_approve = true', 'a caller changes only by being revoked once'],
    ['DELETE FROM caller_token', 'caller tokens are never deleted'],
    ["UPDATE caller_token SET digest = repeat('b', 64)", 'a caller token changes only by being revoked once'],
    ['DELETE FROM read_record', 'read records are never deleted'],
    ["UPDATE read_record SET outcome = 'not_found'", 'read records are never updated'],
    ['DELETE FROM annotation', 'annotations are never deleted'],
    ["UPDATE annotation SET kind = 'rebuttal'", 'annotations are never updated'],
    ['DELETE FROM proposed_entity_merge', 'merge proposals are never deleted'],
    [
      "UPDATE proposed_entity_merge SET reason_code = 'requested'",
      'a merge proposal changes only by being decided once',
    ],
    ['DELETE FROM change_set_caller', 'the caller of a change set is never deleted'],
    ["UPDATE change_set_caller SET caller_id = 'c-1'", 'the caller of a change set is never changed'],
  ])('refuses "%s" with "%s", as the SQLite schema does', async (statement, message) => {
    const schema = nextTestSchema();
    await openOrThrow(schema);
    await queryTestDatabase(`SET search_path = "${schema}", public; ${FIXTURE}`);

    const attempt = queryTestDatabase(`SET search_path = "${schema}", public; ${statement}`);

    await expect(attempt).rejects.toThrow(message);
  });

  it('lets a fact be invalidated once, and refuses a second invalidation', async () => {
    const schema = nextTestSchema();
    await openOrThrow(schema);
    await queryTestDatabase(`SET search_path = "${schema}", public; ${FIXTURE}`);
    const invalidate = `SET search_path = "${schema}", public; UPDATE fact SET invalidated_at = '2026-06-02T00:00:00.000Z'`;

    await queryTestDatabase(invalidate);
    const again = queryTestDatabase(invalidate);

    await expect(again).rejects.toThrow('a fact changes only by being invalidated once, or purged once');
  });

  it('lets an entity be purged once no unpurged fact names it, and refuses a second purge', async () => {
    const schema = nextTestSchema();
    await openOrThrow(schema);
    await queryTestDatabase(`SET search_path = "${schema}", public; ${FIXTURE}`);
    const purge = (id: string, extra = '') =>
      queryTestDatabase(`SET search_path = "${schema}", public;
        UPDATE entity SET name = '[purged]', name_key = '[purged] ' || id,
          purged_at = '2026-06-02T00:00:00.000Z'${extra} WHERE id = '${id}'`);
    const refusal = 'an entity changes only by being purged once';

    // A fact names e-1, and none names e-2.
    await expect(purge('e-1')).rejects.toThrow(refusal);
    await expect(purge('e-2', ", type = 'person'")).rejects.toThrow(refusal);
    await purge('e-2');
    await expect(purge('e-2')).rejects.toThrow(refusal);
  });

  it('leaves a purged fact out of the keyword index', async () => {
    const schema = nextTestSchema();
    await openOrThrow(schema);
    await queryTestDatabase(`SET search_path = "${schema}", public; ${FIXTURE}`);
    const matches = async () =>
      (
        await queryTestDatabase(
          `SELECT count(*)::int AS n FROM "${schema}".fact WHERE statement_tsv @@ phraseto_tsquery('simple', $1)`,
          ['fly.io'],
        )
      ).rows[0]?.n;

    const before = await matches();
    await queryTestDatabase(
      `SET search_path = "${schema}", public; UPDATE fact SET purged_at = '2026-06-02T00:00:00.000Z', statement = '[purged]', object_value = '[purged]'`,
    );

    expect([before, await matches()]).toEqual([1, 0]);
  });
});
