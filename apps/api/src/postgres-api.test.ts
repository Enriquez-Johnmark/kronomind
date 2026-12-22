// FL-129: the HTTP API on the Postgres store. A fact recorded through a route is recalled through a
// route after the store and the app are opened again on the same schema, as a restart does. The
// process itself is not started: main.ts loads the real embedding model, and this uses the fake one.
// Run only when KRONOMIND_TEST_POSTGRES_URL names a database. Every fact below is invented.
import { softwareDevelopmentDomain } from '@kronomind/adapters';
import { createFakeEmbedder, createTestDeps, digestToken, type MemoryStore } from '@kronomind/core';
import { openPostgresMemoryStore } from '@kronomind/storage';
import { RecallOutputSchema } from '@kronomind/transport-json';
import pg from 'pg';
import { afterAll, describe, expect, it } from 'vitest';
import { createApi } from './create-api.ts';

const POSTGRES_TEST_URL = process.env.KRONOMIND_TEST_POSTGRES_URL || null;
const SCHEMA = `api_smoke_${process.pid}`;
const NAMESPACE = 'repo:invented';
const TOKEN = `kmt_${'A'.repeat(43)}`;
const embedder = createFakeEmbedder();

afterAll(async () => {
  if (POSTGRES_TEST_URL === null) return;
  const client = new pg.Client({ connectionString: POSTGRES_TEST_URL });
  await client.connect();
  await client.query(`DROP SCHEMA IF EXISTS "${SCHEMA}" CASCADE`);
  await client.end();
});

async function openStore(): Promise<MemoryStore> {
  const opened = await openPostgresMemoryStore({
    connectionString: POSTGRES_TEST_URL ?? '',
    schema: SCHEMA,
    embeddingModel: embedder.model,
    embeddingDimensions: embedder.dimensions,
  });
  if (!opened.ok) throw new Error(opened.error.message);
  return opened.value;
}

/** The app on a store, and a way to send it a request as the one invented caller. */
function startApp(store: MemoryStore) {
  const deps = createTestDeps({ now: '2026-06-01', store, domain: softwareDevelopmentDomain });
  const app = createApi({ ...deps, embedder, log: () => {} });
  return (rest: string, body?: unknown) =>
    app.request(`/n/${encodeURIComponent(NAMESPACE)}/${rest}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        authorization: `Bearer ${TOKEN}`,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
}

describe.skipIf(POSTGRES_TEST_URL === null)('the HTTP API on Postgres', () => {
  it('recalls a fact recorded through a route after the store and the app are opened again', async () => {
    const before = await openStore();
    const created = await before.createCaller({
      caller: {
        id: 'c-1',
        namespace: NAMESPACE,
        name: 'Invented caller',
        accessLabels: [],
        createdAt: createTestDeps({ now: '2026-06-01' }).now(),
        revokedAt: null,
      },
      token: {
        id: 't-1',
        callerId: 'c-1',
        namespace: NAMESPACE,
        digest: await digestToken(TOKEN),
        createdAt: createTestDeps({ now: '2026-06-01' }).now(),
        revokedAt: null,
      },
    });
    const recorded = await startApp(before)('facts', {
      fact: {
        subject: { type: 'repository', name: 'shop-api' },
        predicate: 'deploys_to',
        object: { value: 'Fly.io' },
        statement: 'shop-api is deployed to Fly.io.',
        valid_from: '2026-03-01',
      },
      source: { kind: 'agent_note' },
    });
    await before.close();

    const after = await openStore();
    const send = startApp(after);
    const recall = async (query: string) =>
      RecallOutputSchema.parse(await (await send(`recall?question=deploy${query}`)).json()).facts.map(
        (found) => found.statement,
      );
    const now = await recall('');
    const beforeItWasTrue = await recall('&as_of=2026-02-01');
    const beforeItWasKnown = await recall('&as_of=2026-04-01&known_at=2026-05-01');
    await after.close();

    expect([created.ok, recorded.status]).toEqual([true, 201]);
    expect(now).toEqual(['shop-api is deployed to Fly.io.']);
    expect(beforeItWasTrue).toEqual([]);
    expect(beforeItWasKnown).toEqual([]);
  });
});
