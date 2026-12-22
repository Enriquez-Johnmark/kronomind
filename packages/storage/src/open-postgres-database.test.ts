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
`;

describe.skipIf(POSTGRES_TEST_URL === null)('openPostgresDatabase', () => {
  it('applies the baseline to a new schema and nothing when the schema is opened again', async () => {
    const schema = nextTestSchema();

    const first = await openOrThrow(schema);
    const second = await openOrThrow(schema);
    const recorded = await queryTestDatabase(
      `SELECT number, name FROM "${schema}".schema_migration ORDER BY number`,
    );

    expect(first.applied).toEqual(['0019_baseline.sql']);
    expect(second.applied).toEqual([]);
    expect(recorded.rows).toEqual([{ number: 19, name: 'baseline' }]);
  });

  it('brings one new schema up to date when two stores open it at once', async () => {
    const schema = nextTestSchema();

    const both = await Promise.all([open(schema), open(schema)]);

    expect(both.map((result) => result.ok)).toEqual([true, true]);
    expect(both.flatMap((result) => (result.ok ? result.value.applied : []))).toEqual(['0019_baseline.sql']);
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
    ["UPDATE entity SET name = 'other'", 'entities are never changed'],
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
