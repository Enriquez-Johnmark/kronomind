// Helpers for the Postgres tests (ADR 0039, 6): the database to test on, and a new schema for each
// store, dropped after the test. Not a test file, and not exported by the package.
import pg from 'pg';
import { dropPostgresSchema } from './drop-postgres-schema.ts';

/**
 * The database the Postgres tests run on, from `KRONOMIND_TEST_POSTGRES_URL`, or null when none is
 * given and they are skipped. The user and the password may come from `PGUSER` and `PGPASSWORD`.
 */
export const POSTGRES_TEST_URL: string | null = process.env.KRONOMIND_TEST_POSTGRES_URL || null;

let schemaCount = 0;
const createdSchemas: string[] = [];

/** A schema name no other test of this run uses. It names the process, so files may run side by side. */
export function nextTestSchema(): string {
  schemaCount += 1;
  const name = `test_${process.pid}_${schemaCount}`;
  createdSchemas.push(name);
  return name;
}

/** Runs one statement on the test database, on a connection of its own. */
export async function queryTestDatabase(
  text: string,
  values: readonly unknown[] = [],
): Promise<pg.QueryResult> {
  if (POSTGRES_TEST_URL === null) throw new Error('No Postgres database is given for the tests.');
  const client = new pg.Client({ connectionString: POSTGRES_TEST_URL });
  await client.connect();
  try {
    return await client.query(text, [...values]);
  } finally {
    await client.end();
  }
}

/** Drops every schema the helpers named so far. Call after each test, once its stores are closed. */
export async function dropTestSchemas(): Promise<void> {
  if (POSTGRES_TEST_URL === null) return;
  for (const schema of createdSchemas.splice(0)) {
    await dropPostgresSchema({ connectionString: POSTGRES_TEST_URL, schema });
  }
}
