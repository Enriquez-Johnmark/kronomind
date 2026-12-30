// The purge command of FL-072, run as a child process of the real entry point on a temporary
// database: it lists a fact's sources, purges one with a reason, and prints no content.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type ChangeSet, createInMemoryStore, type MemoryStore, parseDateInput } from '@kronomind/core';
import {
  createThrowawayPostgresDatabase,
  openPostgresMemoryStore,
  openSqliteMemoryStore,
  type ThrowawayPostgresDatabase,
} from '@kronomind/storage';
import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';
import { createLocalEmbedder } from '@kronomind/embedder';
import { POSTGRES_TEST_URL } from '../evals/open-throwaway-postgres-store.ts';
import { KRONOMIND_TOOLS } from './kronomind-tools.ts';
import { connectInProcess, UNREACHABLE_LLM } from './testing/connect-in-process.ts';
import { startServerProcess } from './testing/server-process.ts';

const MAIN = join(import.meta.dirname, 'main.ts');
const NAMESPACE = 'repo:shop-api';
const MARKER = 'ZEBRA7731';
const directories: string[] = [];
const databases: ThrowawayPostgresDatabase[] = [];

afterEach(async () => {
  for (const database of databases.splice(0)) await database.drop();
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

function day(text: string) {
  const parsed = parseDateInput(text);
  if (!parsed.ok) throw new Error(parsed.error.message);
  return parsed.value;
}

/** A database with one fact about a deploy key, from a source that holds the marker. */
async function createDatabase(
  record: typeof recordDeployKey = recordDeployKey,
): Promise<{ directory: string; path: string }> {
  const directory = mkdtempSync(join(tmpdir(), 'kronomind-purge-'));
  directories.push(directory);
  const path = join(directory, 'kronomind.db');
  // The vectors are written with the local embedder's model name and size, which the
  // command's store checks on open; no model is loaded.
  const embedder = createLocalEmbedder({ cacheDirectory: join(directory, 'models'), allowDownload: false });
  const opened = openSqliteMemoryStore({
    path,
    embeddingModel: embedder.model,
    embeddingDimensions: embedder.dimensions,
  });
  if (!opened.ok) throw new Error(opened.error.message);
  await record(opened.value, embedder.dimensions);
  await opened.value.close();
  return { directory, path };
}

/** Records the fact about the deploy key, with the source it came from. */
async function recordDeployKey(store: MemoryStore, dimensions: number): Promise<void> {
  const at = day('2026-01-10');
  const changeSet: ChangeSet = {
    namespace: NAMESPACE,
    operationId: 'op-1',
    operation: 'remember',
    trigger: 'agent',
    callerId: null,
    reasonCode: 'stated',
    explainedBySourceId: 's-key',
    occurredAt: at,
    changes: [
      {
        kind: 'create_entity',
        entity: { id: 'e-shop', namespace: NAMESPACE, type: 'repository', name: 'shop-api', createdAt: at },
      },
      {
        kind: 'record_source',
        source: {
          id: 's-key',
          namespace: NAMESPACE,
          kind: 'agent_note',
          locator: 'notes/deploy.md',
          version: null,
          content: `The deploy key of shop-api is ${MARKER}.`,
          contentHash: 'h-key',
          observedAt: at,
          createdAt: at,
          purgedAt: null,
          accessLabel: null,
        },
      },
      {
        kind: 'record_fact',
        fact: {
          id: 'f-key',
          namespace: NAMESPACE,
          subjectEntityId: 'e-shop',
          predicate: 'deploys_to',
          object: { kind: 'value', value: MARKER },
          statement: `shop-api deploys with the key ${MARKER}.`,
          confidence: 0.9,
          validFrom: null,
          validTo: null,
          createdAt: at,
          invalidatedAt: null,
          supersededByFactId: null,
          purgedAt: null,
        },
        sourceIds: ['s-key'],
        embedding: new Float32Array(dimensions).fill(0.01),
        singleValued: true,
      },
    ],
  };
  const committed = await store.commit(changeSet);
  if (!committed.ok) throw new Error(committed.error.message);
}

async function run(
  directory: string,
  path: string,
  args: readonly string[],
  namespace: string | null = NAMESPACE,
) {
  const variables: Record<string, string> = { KRONOMIND_DB: path };
  if (namespace !== null) variables.KRONOMIND_NAMESPACE = namespace;
  const started = startServerProcess(MAIN, variables, directory, args);
  started.close();
  return started.finished;
}

/** The tables of the file in which the marker is found, in any column. */
function findMarkerInTables(path: string): string[] {
  const db = new Database(path, { readonly: true });
  try {
    const found: string[] = [];
    const tables = db
      .prepare<[], { name: string }>("SELECT name FROM sqlite_schema WHERE type = 'table'")
      .all();
    for (const { name: table } of tables) {
      for (const { name } of db
        .prepare<[], { name: string }>(`SELECT name FROM pragma_table_info('${table}')`)
        .all()) {
        const row = db
          .prepare<[string], { n: number }>(
            `SELECT count(*) AS n FROM "${table}" WHERE instr(lower(CAST("${name}" AS BLOB)), lower(CAST(? AS BLOB))) > 0`,
          )
          .get(MARKER);
        if ((row?.n ?? 0) > 0) found.push(`${table}.${name}`);
      }
    }
    return found;
  } finally {
    db.close();
  }
}

function purgeEntries(path: string) {
  const db = new Database(path, { readonly: true });
  try {
    return db
      .prepare(
        "SELECT action, target_id, trigger, reason_code FROM audit_log WHERE operation = 'purge' ORDER BY id",
      )
      .all();
  } finally {
    db.close();
  }
}

/** Two people of one name, one of them told apart by a company, and a text about both. All invented. */
async function recordPeople(store: MemoryStore, dimensions: number): Promise<void> {
  const at = day('2026-01-10');
  const person = (id: string, name: string) =>
    ({
      kind: 'create_entity',
      entity: { id, namespace: NAMESPACE, type: 'person', name, createdAt: at },
    }) as const;
  const source = (id: string, content: string) =>
    ({
      kind: 'record_source',
      source: {
        id,
        namespace: NAMESPACE,
        kind: 'agent_note',
        locator: null,
        version: null,
        content,
        contentHash: null,
        observedAt: at,
        createdAt: at,
        purgedAt: null,
        accessLabel: null,
      },
    }) as const;
  const fact = (id: string, subjectEntityId: string, statement: string, sourceId: string) =>
    ({
      kind: 'record_fact',
      fact: {
        id,
        namespace: NAMESPACE,
        subjectEntityId,
        predicate: 'said',
        object: { kind: 'value', value: 'yes' },
        statement,
        confidence: 0.9,
        validFrom: null,
        validTo: null,
        createdAt: at,
        invalidatedAt: null,
        supersededByFactId: null,
        purgedAt: null,
      },
      sourceIds: [sourceId],
      embedding: new Float32Array(dimensions).fill(0.01),
      singleValued: false,
    }) as const;
  const committed = await store.commit({
    namespace: NAMESPACE,
    operationId: 'op-people',
    operation: 'remember',
    trigger: 'agent',
    callerId: null,
    reasonCode: 'stated',
    explainedBySourceId: null,
    occurredAt: at,
    changes: [
      person('e-zebra', `${MARKER} Reyes`),
      person('e-other', `${MARKER} Reyes (Contoso)`),
      person('e-ben', 'Ben Okoro'),
      source('s-both', `${MARKER} Reyes and Ben said yes.`),
      source('s-other', `${MARKER} Reyes (Contoso) said yes.`),
      fact('f-zebra', 'e-zebra', `${MARKER} Reyes said yes.`, 's-both'),
      fact('f-ben', 'e-ben', 'Ben Okoro said yes.', 's-both'),
      fact('f-other', 'e-other', `${MARKER} Reyes (Contoso) said yes.`, 's-other'),
    ],
  });
  if (!committed.ok) throw new Error(committed.error.message);
}

// FL-155, ADR 0049.
describe('the command that purges an entity', () => {
  const PURGE_OTHER = [
    'purge',
    'entity',
    'person',
    `${MARKER.toLowerCase()} reyes (contoso)`,
    '--reason',
    'erasure_requested',
  ];
  const PURGE_ZEBRA = ['purge', 'entity', 'person', `${MARKER} Reyes`, '--reason', 'erasure_requested'];

  it('shows what it would purge, keep and leave, and changes nothing without --confirm', async () => {
    const { directory, path } = await createDatabase(recordPeople);
    const before = findMarkerInTables(path);

    const shown = await run(directory, path, PURGE_ZEBRA);

    expect(shown.code).toBe(0);
    const [toPurge = '', kept = '', left = ''] = shown.standardOutput.split(/\n(?=Kept|Left)/u);
    expect(toPurge).toContain(`person ${MARKER} Reyes`);
    expect(toPurge).toContain(`f-zebra\t${MARKER} Reyes said yes.`);
    expect(toPurge).toContain('s-both');
    expect(kept).toContain('f-ben\tBen Okoro said yes.');
    expect(left).toContain(`e-other\tperson\t${MARKER} Reyes (Contoso)`);
    expect(left).toContain('f-other');
    expect(left).toContain(`s-other\tsource\t${MARKER} Reyes (Contoso) said yes.`);
    expect(shown.standardOutput).toContain('Only these names were looked for');
    expect(shown.standardOutput).toContain('Nothing was changed.');
    expect(findMarkerInTables(path)).toEqual(before);
    expect(purgeEntries(path)).toEqual([]);
  }, 30_000);

  it('purges with --confirm, prints no text, and leaves the name in no table or file', async () => {
    const { directory, path } = await createDatabase(recordPeople);

    const other = await run(directory, path, [...PURGE_OTHER, '--confirm']);
    const zebra = await run(directory, path, [...PURGE_ZEBRA, '--confirm']);

    expect([other.code, zebra.code]).toEqual([0, 0]);
    // The first purge leaves the other person of that name, and says where the name still is.
    const left = other.standardOutput.slice(other.standardOutput.indexOf('Still holds'));
    for (const id of ['e-zebra', 'f-zebra', 's-both']) expect(left).toContain(id);
    expect(left).not.toContain('f-ben');
    expect(zebra.standardOutput).toContain('Purged entities: e-zebra');
    expect(zebra.standardOutput).toContain('Still holds one of the names: nothing');
    expect(zebra.standardOutput).toContain('Not reached');
    expect(zebra.standardOutput).toContain('Purged facts: f-zebra');
    expect(zebra.standardOutput).toContain('Purged sources: s-both');
    expect(zebra.standardOutput).toContain('Freed pages cleared.');
    for (const output of [other, zebra])
      expect(`${output.standardOutput}${output.standardError}`).not.toMatch(new RegExp(MARKER, 'iu'));
    expect(findMarkerInTables(path)).toEqual([]);
    expect(readFileSync(path).includes(MARKER)).toBe(false);
  }, 30_000);

  it('answers not_found for a name it does not know, and clears what an earlier purge left when confirmed', async () => {
    const { directory, path } = await createDatabase(recordPeople);

    const shown = await run(directory, path, [
      'purge',
      'entity',
      'company',
      'x',
      '--reason',
      'secret_stored',
    ]);
    const confirmed = await run(directory, path, [
      'purge',
      'entity',
      'person',
      'x',
      '--reason',
      'secret_stored',
      '--confirm',
    ]);

    expect([shown.code, confirmed.code]).toEqual([1, 1]);
    expect(shown.standardOutput).toMatch(/^not_found: /u);
    expect(shown.standardOutput).not.toContain('Freed pages');
    expect(confirmed.standardOutput).toContain('Freed pages cleared.');
  }, 30_000);

  it('also looks for the other names it is given', async () => {
    const { directory, path } = await createDatabase(recordPeople);

    const shown = await run(directory, path, [...PURGE_ZEBRA, '--also-named', 'Ben Okoro']);

    expect(shown.standardOutput).toContain(`Only these names were looked for: ${MARKER} Reyes, Ben Okoro.`);
    expect(shown.standardOutput.split('\nKept')[0]).toContain('f-ben');
  }, 30_000);
});

describe('the purge command', () => {
  it('lists the sources of a fact, purges one with a reason, and prints no content', async () => {
    const { directory, path } = await createDatabase();

    const listed = await run(directory, path, ['purge', 'sources', 'f-key']);
    const purged = await run(directory, path, ['purge', 'source', 's-key', '--reason', 'secret_stored']);

    expect(listed.code).toBe(0);
    expect(listed.standardOutput).toBe('s-key\tagent_note\tnotes/deploy.md\t2026-01-10T00:00:00.000Z\n');
    expect(purged.code).toBe(0);
    expect(purged.standardOutput).toContain('Purged sources: s-key');
    expect(purged.standardOutput).toContain('Purged facts: f-key');
    expect(purged.standardOutput).toContain('Freed pages cleared.');
    for (const output of [listed, purged]) {
      expect(`${output.standardOutput}${output.standardError}`).not.toContain(MARKER);
    }
    expect(findMarkerInTables(path)).toEqual([]);
    expect(purgeEntries(path)).toEqual([
      { action: 'fact.invalidated', target_id: 'f-key', trigger: 'person', reason_code: 'secret_stored' },
      { action: 'fact.purged', target_id: 'f-key', trigger: 'person', reason_code: 'secret_stored' },
      { action: 'source.purged', target_id: 's-key', trigger: 'person', reason_code: 'secret_stored' },
    ]);
  }, 30_000);

  it('refuses a purge with no reason and leaves the database as it was', async () => {
    const { directory, path } = await createDatabase();

    const refused = await run(directory, path, ['purge', 'source', 's-key']);

    expect(refused.code).not.toBe(0);
    expect(refused.standardOutput).toMatch(/^invalid_input: /);
    expect(findMarkerInTables(path).length).toBeGreaterThan(0);
    expect(purgeEntries(path)).toEqual([]);
  }, 30_000);

  it('refuses to start with no namespace', async () => {
    const { directory, path } = await createDatabase();

    const refused = await run(directory, path, ['purge', 'sources', 'f-key'], null);

    expect(refused.code).not.toBe(0);
    expect(refused.standardError).toContain('KRONOMIND_NAMESPACE is not set');
  }, 30_000);

  it('the server built by the composition root lists no tool for purge', async () => {
    const client = await connectInProcess({
      tools: KRONOMIND_TOOLS,
      store: createInMemoryStore(),
      newId: () => 'id',
      now: '2026-03-10',
      llm: UNREACHABLE_LLM,
    });
    const { tools } = await client.listTools();
    await client.close();

    expect(tools.map((tool) => tool.name).filter((name) => name.includes('purge'))).toEqual([]);
  });
});

// FL-149, ADR 0047. Each test has a Postgres database of its own.
describe.skipIf(POSTGRES_TEST_URL === null)('the purge command on Postgres', () => {
  async function createPostgresDatabase(record: typeof recordDeployKey = recordDeployKey) {
    if (POSTGRES_TEST_URL === null) throw new Error('No Postgres database is given for the tests.');
    const directory = mkdtempSync(join(tmpdir(), 'kronomind-purge-'));
    directories.push(directory);
    const database = await createThrowawayPostgresDatabase(POSTGRES_TEST_URL);
    databases.push(database);
    const embedder = createLocalEmbedder({ cacheDirectory: join(directory, 'models'), allowDownload: false });
    const opened = await openPostgresMemoryStore({
      connectionString: database.connectionString,
      embeddingModel: embedder.model,
      embeddingDimensions: embedder.dimensions,
    });
    if (!opened.ok) throw new Error(opened.error.message);
    await record(opened.value, embedder.dimensions);
    await opened.value.close();
    await database.query('ANALYZE');
    const runOnPostgres = async (args: readonly string[]) => {
      const started = startServerProcess(
        MAIN,
        {
          KRONOMIND_NAMESPACE: NAMESPACE,
          KRONOMIND_POSTGRES_URL: database.connectionString,
          PGUSER: process.env.PGUSER ?? '',
          PGPASSWORD: process.env.PGPASSWORD ?? '',
        },
        directory,
        args,
      );
      started.close();
      return started.finished;
    };
    return { database, run: runOnPostgres };
  }

  it('lists the sources of a fact, purges one, and clears its text from every file of the database', async () => {
    const { database, run: runOnPostgres } = await createPostgresDatabase();

    const listed = await runOnPostgres(['purge', 'sources', 'f-key']);
    const purged = await runOnPostgres(['purge', 'source', 's-key', '--reason', 'erasure_requested']);

    expect([listed.code, listed.standardOutput]).toEqual([
      0,
      's-key\tagent_note\tnotes/deploy.md\t2026-01-10T00:00:00.000Z\n',
    ]);
    expect(purged.code).toBe(0);
    expect(purged.standardOutput).toContain('Purged facts: f-key');
    expect(purged.standardOutput).toContain('No old version of a purged row is left');
    expect(purged.standardOutput).toContain('write-ahead log');
    expect(await database.findInFiles(MARKER)).toEqual([]);
    for (const output of [listed, purged]) {
      const said = `${output.standardOutput}${output.standardError}`;
      expect(said).not.toContain(MARKER);
      expect(said).not.toContain(new URL(database.connectionString).pathname.slice(1));
    }
  }, 60_000);

  it('purges two entities of one name, and leaves the name in no file of the database', async () => {
    const { database, run: runOnPostgres } = await createPostgresDatabase(recordPeople);
    const purge = (name: string) =>
      runOnPostgres(['purge', 'entity', 'person', name, '--reason', 'erasure_requested', '--confirm']);

    const other = await purge(`${MARKER} Reyes (Contoso)`);
    const zebra = await purge(`${MARKER} Reyes`);

    expect([other.code, zebra.code]).toEqual([0, 0]);
    expect(zebra.standardOutput).toContain('Purged entities: e-zebra');
    expect(zebra.standardOutput).toContain('write-ahead log');
    expect(await database.findInFiles(MARKER)).toEqual([]);
  }, 60_000);

  it('exits with 1 when a table could not be cleared, and finishes when the same purge is run again', async () => {
    const { database, run: runOnPostgres } = await createPostgresDatabase();
    const purge = ['purge', 'source', 's-key', '--reason', 'erasure_requested'];
    const reader = await database.holdSnapshot();

    const whileReading = await runOnPostgres(purge);
    await reader.release();
    const afterwards = await runOnPostgres(purge);

    expect(whileReading.code).toBe(1);
    expect(whileReading.standardOutput).toContain('Purged facts: f-key');
    expect(whileReading.standardOutput).toContain('fact: another transaction still keeps old rows');
    expect(whileReading.standardOutput).toContain('run the same purge again');
    expect(afterwards.code).toBe(0);
    expect(await database.findInFiles(MARKER)).toEqual([]);
  }, 60_000);
});
