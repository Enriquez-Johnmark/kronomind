// FL-126 to FL-128, ADR 0039: the storage contract suite against the Postgres store, each case in a
// schema of its own. Run only when KRONOMIND_TEST_POSTGRES_URL names a database.
import type { MemoryStore } from '@kronomind/core';
import { afterAll, describe, expect, it } from 'vitest';
import { describeMemoryStoreContract } from './memory-store-contract.ts';
import { openPostgresMemoryStore } from './open-postgres-memory-store.ts';
import { dropTestSchemas, nextTestSchema, POSTGRES_TEST_URL } from './postgres-test-database.ts';
import { FIXTURE_MODEL } from './sqlite-test-store.ts';

async function open(schema: string): Promise<MemoryStore> {
  const opened = await openPostgresMemoryStore({
    connectionString: POSTGRES_TEST_URL ?? '',
    schema,
    ...FIXTURE_MODEL,
  });
  if (!opened.ok) throw new Error(opened.error.message);
  return opened.value;
}

// Each case has a schema of its own, and dropping about 190 takes longer than a hook's default 10 seconds
// when the other Postgres tests run beside this file.
afterAll(dropTestSchemas, 60_000);

const registered =
  POSTGRES_TEST_URL === null
    ? null
    : describeMemoryStoreContract('the Postgres store', async () => open(nextTestSchema()), {
        openTwoStoresOnOneFile: async () => {
          const schema = nextTestSchema();
          return [await open(schema), await open(schema)];
        },
      });

describe.skipIf(registered === null)('the contract suite against Postgres', () => {
  it('registers every case of every group, with none turned off', () => {
    expect(registered?.['time, reads, commit and refusals']).toBe(133);
    // The cases the in-memory store runs, and P1 and P2 for two stores on one schema.
    expect(registered?.['single-value rule and namespaces']).toBe(42);
    expect(registered?.['keyword lane']).toBe(5);
    expect(registered?.['vector lane']).toBe(6);
  });
});
