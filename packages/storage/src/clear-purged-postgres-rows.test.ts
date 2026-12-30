// FL-149, ADR 0047: what a purge leaves in the files of a Postgres database, and the step that
// clears it. Each test has a database of its own, since a snapshot another test holds open would
// keep the old rows. The text is invented.
import { randomUUID } from 'node:crypto';
import {
  createFakeEmbedder,
  createTestDeps,
  type MemoryStore,
  proposeChange,
  purgeContent,
  purgeEntity,
  recordFacts,
} from '@kronomind/core';
import pg from 'pg';
import { afterEach, describe, expect, it } from 'vitest';
import { clearPurgedPostgresRows } from './clear-purged-postgres-rows.ts';
import {
  createThrowawayPostgresDatabase,
  type ThrowawayPostgresDatabase,
} from './create-throwaway-postgres-database.ts';
import { openPostgresMemoryStore } from './open-postgres-memory-store.ts';
import { POSTGRES_TEST_URL } from './postgres-test-database.ts';

const NAMESPACE = 'support:invented';
const SCHEMA = 'public';
const MARKER = 'ZEBRA7731';

const databases: ThrowawayPostgresDatabase[] = [];
afterEach(async () => {
  for (const database of databases.splice(0)) await database.drop();
});

/** Records a fact and a pending proposal from one source that holds the marker, both short and long. */
async function recordMarker(store: MemoryStore): Promise<string> {
  const deps = createTestDeps({ now: '2026-04-02', store, newId: () => randomUUID() });
  // Random text does not compress, so that Postgres stores the source out of line.
  const filler = Array.from({ length: 400 }, () => randomUUID()).join(' ');
  const source = {
    kind: 'agent_note',
    locator: `notes/${MARKER}`,
    version: null,
    content: `${MARKER} ${filler} ${MARKER}`,
    observedAt: deps.now(),
  } as const;
  const draft = (value: string) => ({
    fact: {
      subjectEntityId: 'e-shop',
      predicate: 'uses_database_version',
      object: { kind: 'value', value } as const,
      statement: `invented-shop runs ${value}.`,
      confidence: 0.9,
      validFrom: null,
      validTo: null,
    },
    newEntities: [],
  });
  const entity = { id: 'e-shop', type: 'repository', name: 'invented-shop' } as const;
  const recorded = await recordFacts(deps, {
    namespace: NAMESPACE,
    trigger: 'agent',
    reasonCode: 'stated',
    source,
    drafts: [{ ...draft(MARKER), newEntities: [entity] }],
    restatedFactIds: [],
  });
  if (!recorded.ok) throw new Error(recorded.error.message);
  const proposed = await proposeChange(deps, {
    namespace: NAMESPACE,
    trigger: 'agent',
    reasonCode: 'reported_wrong',
    storedFactId: recorded.value.factIds[0] ?? '',
    supersession: { kind: 'correction' },
    newFact: draft(`${MARKER} again`),
    source,
  });
  if (!proposed.ok) throw new Error(proposed.error.message);
  return recorded.value.sourceId;
}

/** A database of its own in which a source holding the marker was recorded, analysed and purged. */
async function createPurgedDatabase(): Promise<ThrowawayPostgresDatabase> {
  if (POSTGRES_TEST_URL === null) throw new Error('No Postgres database is given for the tests.');
  const database = await createThrowawayPostgresDatabase(POSTGRES_TEST_URL);
  databases.push(database);
  const embedder = createFakeEmbedder();
  const opened = await openPostgresMemoryStore({
    connectionString: database.connectionString,
    schema: SCHEMA,
    embeddingModel: embedder.model,
    embeddingDimensions: embedder.dimensions,
  });
  if (!opened.ok) throw new Error(opened.error.message);
  const store = opened.value;
  const sourceId = await recordMarker(store);
  // As autovacuum does: it copies sample values of each column into the planner's statistics.
  await database.query('ANALYZE');
  const purged = await purgeContent(createTestDeps({ now: '2026-04-03', store, newId: () => randomUUID() }), {
    namespace: NAMESPACE,
    trigger: 'person',
    reasonCode: 'erasure_requested',
    sourceId,
  });
  if (!purged.ok) throw new Error(purged.error.message);
  await store.close();
  return database;
}

describe.skipIf(POSTGRES_TEST_URL === null)('clearPurgedPostgresRows', () => {
  it('removes a purged text from every file of the database, which the purge alone does not', async () => {
    const database = await createPurgedDatabase();
    const address = { connectionString: database.connectionString, schema: SCHEMA };
    const before = await database.findInFiles(MARKER);

    const cleared = await clearPurgedPostgresRows(address);

    expect(before).toEqual(
      expect.arrayContaining(['fact', 'fact_statement_tsv', 'pg_statistic', 'proposed_change', 'source']),
    );
    expect(cleared).toEqual({ ok: true, value: { unfinished: [] } });
    expect(await database.findInFiles(MARKER)).toEqual([]);
  }, 30_000);

  it('removes the name of a purged entity from every file of the database, its unique index included', async () => {
    if (POSTGRES_TEST_URL === null) throw new Error('No Postgres database is given for the tests.');
    const database = await createThrowawayPostgresDatabase(POSTGRES_TEST_URL);
    databases.push(database);
    const embedder = createFakeEmbedder();
    const opened = await openPostgresMemoryStore({
      connectionString: database.connectionString,
      schema: SCHEMA,
      embeddingModel: embedder.model,
      embeddingDimensions: embedder.dimensions,
    });
    if (!opened.ok) throw new Error(opened.error.message);
    const store = opened.value;
    const deps = createTestDeps({ now: '2026-04-02', store, newId: () => randomUUID() });
    const recorded = await recordFacts(deps, {
      namespace: NAMESPACE,
      trigger: 'agent',
      reasonCode: 'stated',
      source: { kind: 'agent_note', locator: null, version: null, content: MARKER, observedAt: deps.now() },
      restatedFactIds: [],
      drafts: [
        {
          fact: {
            subjectEntityId: 'e-named',
            predicate: 'uses_database_version',
            object: { kind: 'value', value: 'none' },
            statement: `${MARKER} runs none.`,
            confidence: 1,
            validFrom: null,
            validTo: null,
          },
          newEntities: [{ id: 'e-named', type: 'repository', name: `Invented ${MARKER}` }],
        },
      ],
    });
    if (!recorded.ok) throw new Error(recorded.error.message);
    await database.query('ANALYZE');
    const purged = await purgeEntity(deps, {
      namespace: NAMESPACE,
      trigger: 'person',
      reasonCode: 'erasure_requested',
      entityId: 'e-named',
    });
    if (!purged.ok) throw new Error(purged.error.message);
    await store.close();
    const before = await database.findInFiles(MARKER);

    const cleared = await clearPurgedPostgresRows({
      connectionString: database.connectionString,
      schema: SCHEMA,
    });

    expect(before).toEqual(expect.arrayContaining(['entity', 'entity_namespace_type_name_key_key']));
    expect(cleared).toEqual({ ok: true, value: { unfinished: [] } });
    expect(await database.findInFiles(MARKER)).toEqual([]);
  }, 30_000);

  it('names a table whose old rows an open transaction keeps, and finishes once it has ended', async () => {
    const database = await createPurgedDatabase();
    const address = { connectionString: database.connectionString, schema: SCHEMA };
    // The transaction must be older than the rows' end, so the purge is made again under it.
    const held = await database.holdSnapshot();
    await database.query(
      `INSERT INTO source (id, namespace, kind, content, observed_at, created_at)
       VALUES ('s-late', $1, 'agent_note', $2, '2026-04-02T00:00:00.000Z', '2026-04-02T00:00:00.000Z')`,
      [NAMESPACE, `${MARKER} late.`],
    );
    await database.query(
      `UPDATE source SET content = '[purged]', purged_at = '2026-04-03T00:00:00.000Z' WHERE id = 's-late'`,
    );

    const whileOpen = await clearPurgedPostgresRows({ ...address, oldRowsPatienceMs: 0 });
    const foundWhileOpen = await database.findInFiles(MARKER);
    await held.release();
    const afterwards = await clearPurgedPostgresRows(address);

    if (!whileOpen.ok) throw new Error(whileOpen.error.message);
    expect(whileOpen.value.unfinished).toContainEqual({ table: 'source', reason: 'old_rows_kept' });
    expect(foundWhileOpen).toContain('source');
    expect(afterwards).toEqual({ ok: true, value: { unfinished: [] } });
    expect(await database.findInFiles(MARKER)).toEqual([]);
  }, 30_000);

  it('waits a moment for a transaction that ends soon, such as a read of a busy API', async () => {
    const database = await createPurgedDatabase();
    const reader = await database.holdSnapshot();
    // Real time, unlike any other test: what is tested is waiting for Postgres. The reader ends well
    // within the five seconds the clearing waits.
    const released = new Promise<void>((resolve) => {
      setTimeout(() => void reader.release().then(resolve), 700);
    });

    const cleared = await clearPurgedPostgresRows({
      connectionString: database.connectionString,
      schema: SCHEMA,
    });
    await released;

    // The statistics are renewed under the reader's snapshot, so their old rows are kept until it ends.
    expect(cleared).toEqual({ ok: true, value: { unfinished: [] } });
    expect(await database.findInFiles(MARKER)).toEqual([]);
  }, 30_000);

  it('names a table that stayed locked, and still clears the others', async () => {
    const database = await createPurgedDatabase();
    const reader = new pg.Client({ connectionString: database.connectionString });
    await reader.connect();
    await reader.query('BEGIN');
    await reader.query('LOCK TABLE source IN ACCESS SHARE MODE');

    const cleared = await clearPurgedPostgresRows({
      connectionString: database.connectionString,
      schema: SCHEMA,
      lockTimeoutMs: 200,
    });
    await reader.end();

    expect(cleared).toEqual({ ok: true, value: { unfinished: [{ table: 'source', reason: 'locked' }] } });
    const found = await database.findInFiles(MARKER);
    expect(found).toContain('source');
    for (const cleared of ['fact', 'fact_statement_tsv', 'proposed_change'])
      expect(found).not.toContain(cleared);
  }, 30_000);

  it('waits as long as it must on a server that limits how long a statement may run', async () => {
    const database = await createPurgedDatabase();
    const name = new URL(database.connectionString).pathname.slice(1);
    await database.query(`ALTER DATABASE "${name}" SET statement_timeout = '100ms'`);
    const reader = new pg.Client({ connectionString: database.connectionString });
    await reader.connect();
    await reader.query('BEGIN');
    await reader.query('LOCK TABLE source IN ACCESS SHARE MODE');

    const cleared = await clearPurgedPostgresRows({
      connectionString: database.connectionString,
      schema: SCHEMA,
      lockTimeoutMs: 400,
    });
    await reader.end();

    // Without a limit of its own, the wait for the lock would end as an error that names no table.
    expect(cleared).toEqual({ ok: true, value: { unfinished: [{ table: 'source', reason: 'locked' }] } });
  }, 30_000);

  it('names a table the role may not vacuum, such as the statistics of a database it does not own', async () => {
    const database = await createPurgedDatabase();
    const role = `test_role_${randomUUID().replaceAll('-', '')}`;
    const url = new URL(database.connectionString);
    url.username = role;
    url.password = randomUUID();
    await database.query(`CREATE ROLE ${role} LOGIN PASSWORD '${url.password}'`);
    try {
      await database.query(`GRANT USAGE ON SCHEMA ${SCHEMA} TO ${role}`);
      await database.query(`GRANT MAINTAIN ON ALL TABLES IN SCHEMA ${SCHEMA} TO ${role}`);

      const cleared = await clearPurgedPostgresRows({ connectionString: url.toString(), schema: SCHEMA });

      expect(cleared).toEqual({
        ok: true,
        value: { unfinished: [{ table: 'pg_statistic', reason: 'not_permitted' }] },
      });
    } finally {
      await database.query(`DROP OWNED BY ${role}`);
      await database.query(`DROP ROLE ${role}`);
    }
  }, 30_000);
});

describe('clearPurgedPostgresRows without a database', () => {
  it('refuses a schema name that is not a plain identifier', async () => {
    const cleared = await clearPurgedPostgresRows({
      connectionString: 'postgres://127.0.0.1:1/none',
      schema: 'a"; DROP',
    });

    expect(cleared.ok ? null : cleared.error.code).toBe('invalid_input');
  });

  it('returns storage_failed, without the address, when the database cannot be reached', async () => {
    const cleared = await clearPurgedPostgresRows({
      connectionString: 'postgres://127.0.0.1:1/invented_name',
      schema: SCHEMA,
    });

    expect(cleared.ok ? null : cleared.error.code).toBe('storage_failed');
    expect(cleared.ok ? '' : cleared.error.message).not.toContain('invented_name');
  });
});
