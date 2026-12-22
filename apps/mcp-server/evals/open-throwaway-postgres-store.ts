// A Postgres store in a new schema, for a measurement or a test that runs on Postgres (FL-130), and
// the way to drop the schema afterwards. The database is the one KRONOMIND_TEST_POSTGRES_URL names:
// one the tests and measurements may write to (ADR 0039, 6).
import type { MemoryStore } from '@kronomind/core';
import { openPostgresMemoryStore } from '@kronomind/storage';
import pg from 'pg';

/** The database to measure and test on, or null when none is given. */
export const POSTGRES_TEST_URL: string | null = process.env.KRONOMIND_TEST_POSTGRES_URL || null;

let schemaCount = 0;

/**
 * A new store in a schema of its own, with the function that drops the schema. Close the store
 * first: whoever uses it closes it, as a scenario run and a measurement each do.
 */
export async function openThrowawayPostgresStore(
  purpose: string,
  model: { readonly embeddingModel: string; readonly embeddingDimensions: number },
): Promise<{
  readonly store: MemoryStore;
  readonly analyzeSchema: () => Promise<void>;
  readonly dropSchema: () => Promise<void>;
}> {
  if (POSTGRES_TEST_URL === null) throw new Error('KRONOMIND_TEST_POSTGRES_URL names no database.');
  const connectionString = POSTGRES_TEST_URL;
  schemaCount += 1;
  const schema = `${purpose}_${process.pid}_${schemaCount}`;
  const opened = await openPostgresMemoryStore({ connectionString, schema, ...model });
  if (!opened.ok) throw new Error(opened.error.message);
  const store = opened.value;
  const run = async (work: (client: pg.Client) => Promise<void>) => {
    const client = new pg.Client({ connectionString });
    await client.connect();
    try {
      await work(client);
    } finally {
      await client.end();
    }
  };
  // Gathers the planner's statistics on every table of the schema, as autovacuum does for a
  // database in use; a measurement right after a bulk load would otherwise plan with none (FL-130).
  const analyzeSchema = () =>
    run(async (client) => {
      const tables = await client.query<{ tablename: string }>(
        'SELECT tablename FROM pg_tables WHERE schemaname = $1',
        [schema],
      );
      for (const { tablename } of tables.rows) await client.query(`ANALYZE "${schema}"."${tablename}"`);
    });
  const dropSchema = () =>
    run(async (client) => void (await client.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`)));
  return { store, analyzeSchema, dropSchema };
}
