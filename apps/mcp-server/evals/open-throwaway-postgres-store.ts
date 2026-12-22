// A Postgres store in a new schema, for a measurement or a test that runs on Postgres (FL-130), and
// the way to drop the schema afterwards. The database is the one KRONOMIND_TEST_POSTGRES_URL names:
// one the tests and measurements may write to (ADR 0039, 6).
import type { MemoryStore } from '@kronomind/core';
import { analyzePostgresSchema, dropPostgresSchema, openPostgresMemoryStore } from '@kronomind/storage';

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
  const address = { connectionString, schema };
  const analyzeSchema = () => analyzePostgresSchema(address);
  const dropSchema = () => dropPostgresSchema(address);
  return { store, analyzeSchema, dropSchema };
}
