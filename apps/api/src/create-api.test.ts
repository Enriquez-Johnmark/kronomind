// The HTTP API of FL-107 through Hono's app.request, with no network port. Every caller is invented.
import { softwareDevelopmentDomain } from '@kronomind/adapters';
import { createTestDeps, digestToken, proposeChange } from '@kronomind/core';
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
    canApprove: false,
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

  it('answers an unknown token, a revoked one, and one of another namespace with 401 invalid_token, and records no fact', async () => {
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

const WARD_A_TOKEN = `kmt_${'C'.repeat(43)}`;
const WARD_B_TOKEN = `kmt_${'D'.repeat(43)}`;

/** An API with two invented callers in one namespace: one holds `ward:a`, the other `ward:b`. */
async function createWardSession() {
  const deps = createTestDeps({ now: '2026-06-01', domain: softwareDevelopmentDomain });
  for (const [id, label, token] of [
    ['c-a', 'ward:a', WARD_A_TOKEN],
    ['c-b', 'ward:b', WARD_B_TOKEN],
  ] as const) {
    const created = await deps.store.createCaller({
      caller: {
        id,
        namespace: NAMESPACE,
        name: `Invented caller of ${label}`,
        accessLabels: [label],
        canApprove: false,
        createdAt: deps.now(),
        revokedAt: null,
      },
      token: {
        id: `t-${id}`,
        callerId: id,
        namespace: NAMESPACE,
        digest: await digestToken(token),
        createdAt: deps.now(),
        revokedAt: null,
      },
    });
    if (!created.ok) throw new Error(created.error.message);
  }
  const app = createApi({ ...deps, log: () => {} });
  const send = (token: string, rest: string, body?: unknown) =>
    app.request(path(rest), {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  return { deps, send };
}

/** A fact about a repository of the given name, from an agent note with the given access label, if any. */
function factAbout(repository: string, accessLabel?: string) {
  return {
    fact: {
      subject: { type: 'repository', name: repository },
      predicate: 'deploys_to',
      object: { value: 'Fly.io' },
      statement: `${repository} is deployed to Fly.io.`,
    },
    source: { kind: 'agent_note', ...(accessLabel === undefined ? {} : { access_label: accessLabel }) },
  };
}

const RecordedSchema = z.object({ fact: RecordedFactOutputSchema });

describe('the HTTP API, for callers with access labels', () => {
  it('shows each caller only the facts of the sources it may read, in recall and in history', async () => {
    const { send } = await createWardSession();
    const fromA = RecordedSchema.parse(
      await (await send(WARD_A_TOKEN, 'facts', factAbout('ward-a-app', 'ward:a'))).json(),
    );
    const fromB = RecordedSchema.parse(
      await (await send(WARD_B_TOKEN, 'facts', factAbout('ward-b-app', 'ward:b'))).json(),
    );
    const open = RecordedSchema.parse(
      await (await send(WARD_A_TOKEN, 'facts', factAbout('shared-app'))).json(),
    );
    const recalledBy = async (token: string) =>
      RecallOutputSchema.parse(await (await send(token, 'recall?question=deployed')).json())
        .facts.map((found) => found.fact_id)
        .sort();

    const historyOfBByA = await send(WARD_A_TOKEN, `facts/${encodeURIComponent(fromB.fact.fact_id)}/history`);
    const historyOfBByB = await send(WARD_B_TOKEN, `facts/${encodeURIComponent(fromB.fact.fact_id)}/history`);

    expect(await recalledBy(WARD_A_TOKEN)).toEqual([fromA.fact.fact_id, open.fact.fact_id].sort());
    expect(await recalledBy(WARD_B_TOKEN)).toEqual([fromB.fact.fact_id, open.fact.fact_id].sort());
    expect([historyOfBByA.status, historyOfBByB.status]).toEqual([404, 200]);
  });

  it("refuses an access label that is not one of the caller's own with 400, and records nothing", async () => {
    const { send } = await createWardSession();

    const refused = await send(WARD_A_TOKEN, 'facts', factAbout('ward-b-app', 'ward:b'));
    const recalled = await send(WARD_B_TOKEN, 'recall?question=deployed');

    expect(refused.status).toBe(400);
    expect(ErrorSchema.parse(await refused.json()).error.code).toBe('invalid_input');
    expect(RecallOutputSchema.parse(await recalled.json()).facts).toEqual([]);
  });

  it('lists a pending proposal only to a caller who may read the fact it would change', async () => {
    const { deps, send } = await createWardSession();
    const fromA = RecordedSchema.parse(
      await (await send(WARD_A_TOKEN, 'facts', factAbout('ward-a-app', 'ward:a'))).json(),
    );
    const proposed = await proposeChange(deps, {
      namespace: NAMESPACE,
      trigger: 'maintenance',
      reasonCode: 'judged_wrong',
      storedFactId: fromA.fact.fact_id,
      supersession: { kind: 'retraction' },
      newFact: null,
      source: {
        kind: 'agent_note',
        locator: null,
        version: null,
        content: 'An invented note.',
        observedAt: deps.now(),
      },
    });
    if (!proposed.ok) throw new Error(proposed.error.message);
    const ProposalsSchema = z.object({ proposals: z.array(z.object({ proposal_id: z.string() })) });
    const listedBy = async (token: string) =>
      ProposalsSchema.parse(await (await send(token, 'proposals')).json()).proposals.map(
        (pending) => pending.proposal_id,
      );

    expect(await listedBy(WARD_A_TOKEN)).toEqual([proposed.value.proposalId]);
    expect(await listedBy(WARD_B_TOKEN)).toEqual([]);
  });
});

describe('the HTTP API, and annotations', () => {
  it('lets a caller annotate a fact it may read, shows the annotation with the fact, and answers 404 for one it may not', async () => {
    const { send } = await createWardSession();
    const fromA = RecordedSchema.parse(
      await (await send(WARD_A_TOKEN, 'facts', factAbout('ward-a-app', 'ward:a'))).json(),
    );
    const annotations = `facts/${encodeURIComponent(fromA.fact.fact_id)}/annotations`;

    const byA = await send(WARD_A_TOKEN, annotations, {
      kind: 'amendment_request',
      text: 'Please correct this.',
    });
    const byB = await send(WARD_B_TOKEN, annotations, { kind: 'amendment_request', text: 'Not my fact.' });
    const badKind = await send(WARD_A_TOKEN, annotations, { kind: 'comment', text: 'A comment.' });
    const recalled = RecallOutputSchema.parse(
      await (await send(WARD_A_TOKEN, 'recall?question=deployed')).json(),
    );

    expect([byA.status, byB.status, badKind.status]).toEqual([201, 404, 400]);
    expect(z.object({ annotation_id: z.string() }).safeParse(await byA.json()).success).toBe(true);
    expect(recalled.facts[0]?.annotations.map(({ kind, text }) => ({ kind, text }))).toEqual([
      { kind: 'amendment_request', text: 'Please correct this.' },
    ]);
  });
});

describe('the HTTP API, and the read log', () => {
  it("records each caller's read with the facts it returned, and each refused request with no caller", async () => {
    const { deps, send } = await createWardSession();
    const fromA = RecordedSchema.parse(
      await (await send(WARD_A_TOKEN, 'facts', factAbout('ward-a-app', 'ward:a'))).json(),
    );

    await send(WARD_A_TOKEN, 'recall?question=deployed');
    await send(WARD_B_TOKEN, `facts/${encodeURIComponent(fromA.fact.fact_id)}/history`);
    await send(WARD_B_TOKEN, 'proposals');
    await send(`kmt_${'E'.repeat(43)}`, 'recall?question=deployed');
    await app(deps).request(path('proposals'));
    const records = await deps.store.listReadRecords({
      namespace: NAMESPACE,
      callerId: null,
      factId: null,
      readFrom: null,
      readUntil: null,
      limit: 10,
    });

    expect(
      records.ok &&
        records.value
          .map(({ callerId, kind, outcome, factIds }) => ({ callerId, kind, outcome, factIds }))
          .reverse(),
    ).toEqual([
      { callerId: 'c-a', kind: 'record_fact', outcome: 'ok', factIds: [fromA.fact.fact_id] },
      { callerId: 'c-a', kind: 'recall', outcome: 'ok', factIds: [fromA.fact.fact_id] },
      { callerId: 'c-b', kind: 'fact_history', outcome: 'not_found', factIds: [] },
      { callerId: 'c-b', kind: 'list_proposals', outcome: 'ok', factIds: [] },
      { callerId: null, kind: 'refused', outcome: 'unauthorized', factIds: [] },
      { callerId: null, kind: 'refused', outcome: 'unauthorized', factIds: [] },
    ]);
  });
});

/** The API on the given dependencies, for a request sent without the session's helper. */
function app(deps: ReturnType<typeof createTestDeps>) {
  return createApi({ ...deps, log: () => {} });
}
