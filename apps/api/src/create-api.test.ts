// The HTTP API of FL-107 through Hono's app.request, with no network port. Every caller is invented.
import { createTestDeps, digestToken } from '@kronomind/core';
import { softwareDevelopmentDomain } from '@kronomind/graph-rag';
import {
  FactHistoryOutputSchema,
  RecallOutputSchema,
  RecordedFactOutputSchema,
} from '@kronomind/transport-json';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createApi } from './create-api.ts';

const NAMESPACE = 'repo:shop-api';
const TOKEN = `kmt_${'A'.repeat(43)}`;
const OTHER_TOKEN = `kmt_${'B'.repeat(43)}`;
const path = (rest: string, namespace = NAMESPACE) => `/n/${encodeURIComponent(namespace)}/${rest}`;

async function createSession() {
  const deps = createTestDeps({ now: '2026-06-01', domain: softwareDevelopmentDomain });
  const caller = {
    id: 'c-1',
    namespace: NAMESPACE,
    name: 'Invented caller',
    accessLabels: [],
    createdAt: deps.now(),
    revokedAt: null,
  } as const;
  const created = await deps.store.createCaller({
    caller,
    token: {
      id: 't-1',
      callerId: 'c-1',
      namespace: NAMESPACE,
      digest: await digestToken(TOKEN),
      createdAt: deps.now(),
      revokedAt: null,
    },
  });
  if (!created.ok) throw new Error(created.error.message);
  const app = createApi({ ...deps, log: () => {} });
  const send = (rest: string, init: { token?: string | null; body?: unknown; namespace?: string } = {}) => {
    const headers: Record<string, string> = {};
    if (init.token !== null) headers.authorization = `Bearer ${init.token ?? TOKEN}`;
    if (init.body !== undefined) headers['content-type'] = 'application/json';
    return app.request(path(rest, init.namespace), {
      method: init.body === undefined ? 'GET' : 'POST',
      headers,
      ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
    });
  };
  return { deps, send };
}

const FACT = {
  fact: {
    subject: { type: 'repository', name: 'shop-api' },
    predicate: 'deploys_to',
    object: { value: 'Fly.io' },
    statement: 'shop-api is deployed to Fly.io.',
  },
  source: { kind: 'agent_note' },
};

const ErrorSchema = z.object({ error: z.object({ code: z.string(), message: z.string() }) });

describe('the HTTP API', () => {
  it('answers a request with no token with 401 and a Bearer challenge without an error code', async () => {
    const { send } = await createSession();

    const response = await send('recall?question=deploy', { token: null });

    expect(response.status).toBe(401);
    expect(response.headers.get('www-authenticate')).toBe('Bearer realm="kronomind"');
  });

  it('answers an unknown token, a revoked one, and one of another namespace with 401 invalid_token, and records nothing', async () => {
    const { deps, send } = await createSession();
    const revoked = await deps.store.revokeCallerToken({
      namespace: NAMESPACE,
      tokenId: 't-1',
      revokedAt: deps.now(),
    });
    if (!revoked.ok) throw new Error(revoked.error.message);

    const responses = [
      await send('facts', { token: OTHER_TOKEN, body: FACT }),
      await send('facts', { body: FACT }),
      await send('facts', { body: FACT, namespace: 'repo:other' }),
    ];

    expect(responses.map((response) => response.status)).toEqual([401, 401, 401]);
    for (const response of responses) {
      expect(response.headers.get('www-authenticate')).toContain('error="invalid_token"');
    }
    const facts = await deps.store.listFacts({
      namespace: NAMESPACE,
      subjectEntityId: null,
      predicate: null,
      touchingEntityIds: null,
      supersededByFactId: null,
      time: 'all',
      limit: 10,
      access: null,
    });
    expect(facts.ok && facts.value).toEqual([]);
  });

  it('refuses every route with 401 when the token is missing or unknown', async () => {
    const { send } = await createSession();
    const routes = [
      { rest: 'recall?question=deploy' },
      { rest: 'facts', body: FACT },
      { rest: 'facts/f-1/history' },
      { rest: 'proposals' },
    ];

    const statuses = [];
    for (const route of routes) {
      for (const token of [null, OTHER_TOKEN]) {
        statuses.push((await send(route.rest, { token, body: route.body })).status);
      }
    }

    expect(statuses).toEqual(Array.from({ length: 8 }, () => 401));
  });

  it('records a fact, recalls it, and shows its history, in the JSON of the MCP tools', async () => {
    const { send } = await createSession();

    const recorded = await send('facts', { body: FACT });
    const recalled = await send('recall?question=deploy');
    const factId = RecallOutputSchema.parse(await recalled.json()).facts[0]?.fact_id ?? '';
    const history = await send(`facts/${encodeURIComponent(factId)}/history`);

    expect([recorded.status, recalled.status, history.status]).toEqual([201, 200, 200]);
    expect(z.object({ fact: RecordedFactOutputSchema }).parse(await recorded.json()).fact.outcome).toBe(
      'recorded',
    );
    expect(
      FactHistoryOutputSchema.parse(await history.json()).entries.map((entry) => entry.statement),
    ).toEqual(['shop-api is deployed to Fly.io.']);
  });

  it('lists the pending proposals of the namespace, none here', async () => {
    const { send } = await createSession();

    const response = await send('proposals');

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ proposals: [] });
  });

  it('answers an invalid input with 400 and the error code, and an unknown fact with 404', async () => {
    const { send } = await createSession();

    const invalid = await send('facts', { body: { fact: { predicate: 'deploys_to' } } });
    const missing = await send('facts/f-missing/history');

    expect([invalid.status, missing.status]).toEqual([400, 404]);
    expect(ErrorSchema.parse(await invalid.json()).error.code).toBe('invalid_input');
    expect(ErrorSchema.parse(await missing.json()).error.code).toBe('not_found');
  });
});
