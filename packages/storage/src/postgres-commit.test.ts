// FL-126, ADR 0040: commits on one namespace take turns, so that two at once cannot both pass the
// single-value rule. The contract suite commits one store after the other; these commits race.
// Run only when KRONOMIND_TEST_POSTGRES_URL names a database.
import type { MemoryStore } from '@kronomind/core';
import { afterEach, describe, expect, it } from 'vitest';
import { at, changeSet, entity, fact, recordFact, source } from './memory-store-contract.ts';
import { openPostgresMemoryStore } from './open-postgres-memory-store.ts';
import { dropTestSchemas, nextTestSchema, POSTGRES_TEST_URL } from './postgres-test-database.ts';
import { FIXTURE_MODEL } from './sqlite-test-store.ts';

const opened: MemoryStore[] = [];

afterEach(async () => {
  for (const store of opened.splice(0)) await store.close();
  await dropTestSchemas();
});

async function open(schema: string): Promise<MemoryStore> {
  const result = await openPostgresMemoryStore({
    connectionString: POSTGRES_TEST_URL ?? '',
    schema,
    ...FIXTURE_MODEL,
  });
  if (!result.ok) throw new Error(result.error.message);
  opened.push(result.value);
  return result.value;
}

/** A repository and a note in a namespace of its own, so that each pair races alone. */
function seed(namespace: string) {
  return changeSet(
    `op-seed-${namespace}`,
    '2026-06-01',
    [
      { kind: 'create_entity', entity: entity(`e-${namespace}`, 'shop-api', 'repository', namespace) },
      { kind: 'record_source', source: source(`s-${namespace}`, '2026-06-01', 'A note.', namespace) },
    ],
    { namespace },
  );
}

/** A current port of the repository: two of these, with different values, conflict. */
function port(namespace: string, id: string, value: string) {
  return changeSet(
    `op-${id}`,
    '2026-06-02',
    [
      recordFact(
        fact(id, 'listens_on_port', value, {
          namespace,
          subjectEntityId: `e-${namespace}`,
          createdAt: at('2026-06-02'),
        }),
        { sourceIds: [`s-${namespace}`] },
      ),
    ],
    { namespace },
  );
}

describe.skipIf(POSTGRES_TEST_URL === null)('the Postgres commit', () => {
  it('lets exactly one of two conflicting commits sent at once succeed, in each of ten namespaces', async () => {
    const schema = nextTestSchema();
    const [first, second] = [await open(schema), await open(schema)];
    const namespaces = Array.from({ length: 10 }, (_, index) => `repo:race-${index}`);
    for (const namespace of namespaces) expect((await first.commit(seed(namespace))).ok).toBe(true);

    const races = await Promise.all(
      namespaces.map((namespace, index) =>
        Promise.all([
          first.commit(port(namespace, `port-a-${index}`, '5432')),
          second.commit(port(namespace, `port-b-${index}`, '5433')),
        ]),
      ),
    );

    expect(races.map((pair) => pair.map((result) => (result.ok ? 'ok' : result.error.code)).sort())).toEqual(
      namespaces.map(() => ['conflict', 'ok']),
    );
  });
});
