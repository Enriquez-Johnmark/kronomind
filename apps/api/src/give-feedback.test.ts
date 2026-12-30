// FL-147: feedback on a recalled fact, over the HTTP API. Every fact and caller below is invented.
import {
  createTestDeps,
  type Domain,
  digestToken,
  type FactId,
  recordFacts,
  TEST_DOMAIN,
  withPredicatePolicy,
} from '@kronomind/core';
import { actOnFeedback } from '@kronomind/maintenance';
import { FactHistoryOutputSchema, GiveFeedbackOutputSchema } from '@kronomind/transport-json';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createApi } from './create-api.ts';

const NAMESPACE = 'repo:invented-shop';
const LABEL = 'desk:billing';
const PREDICATE = 'uses_database_version';
/** One caller that may read the labelled fact, and one that may not. */
const TOKENS = { billing: `kmt_${'B'.repeat(43)}`, sales: `kmt_${'S'.repeat(43)}` };

/** An API over one fact whose only source carries an access label, with the feedback responder. */
async function createSession(domain: Domain = TEST_DOMAIN) {
  const deps = createTestDeps({ now: '2026-05-02', domain });
  const recorded = await recordFacts(deps, {
    namespace: NAMESPACE,
    trigger: 'agent',
    reasonCode: 'stated',
    source: {
      kind: 'agent_note',
      locator: null,
      version: null,
      content: 'invented-shop runs PostgreSQL 14.',
      observedAt: deps.now(),
      accessLabel: LABEL,
    },
    drafts: [
      {
        fact: {
          subjectEntityId: 'e-shop',
          predicate: PREDICATE,
          object: { kind: 'value', value: 'PostgreSQL 14' },
          statement: 'invented-shop runs PostgreSQL 14',
          confidence: 0.5,
          validFrom: null,
          validTo: null,
        },
        newEntities: [{ id: 'e-shop', type: 'repository', name: 'invented-shop' }],
      },
    ],
    restatedFactIds: [],
  });
  if (!recorded.ok) throw new Error(recorded.error.message);
  for (const [name, token] of Object.entries(TOKENS)) {
    const created = await deps.store.createCaller({
      caller: {
        id: `c-${name}`,
        namespace: NAMESPACE,
        name: `Invented ${name} desk`,
        accessLabels: name === 'billing' ? [LABEL] : [],
        canApprove: false,
        createdAt: deps.now(),
        revokedAt: null,
      },
      token: {
        id: `t-${name}`,
        callerId: `c-${name}`,
        namespace: NAMESPACE,
        digest: await digestToken(token),
        createdAt: deps.now(),
        revokedAt: null,
      },
    });
    if (!created.ok) throw new Error(created.error.message);
  }
  const app = createApi({ ...deps, feedbackResponder: actOnFeedback, log: () => {} });
  const send = (caller: keyof typeof TOKENS, rest: string, body?: unknown) =>
    app.request(`/n/${encodeURIComponent(NAMESPACE)}/facts/${rest}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { authorization: `Bearer ${TOKENS[caller]}`, 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  const factId: FactId = recorded.value.factIds[0] ?? '';
  const listFeedback = async () => {
    const listed = await deps.store.listFeedback({ namespace: NAMESPACE, factId });
    if (!listed.ok) throw new Error(listed.error.message);
    return listed.value;
  };
  return { store: deps.store, factId, send, listFeedback };
}

async function codeOf(response: Response): Promise<string> {
  return z.object({ error: z.object({ code: z.string() }) }).parse(await response.json()).error.code;
}

describe('POST facts/:factId/feedback', () => {
  it.each([
    ['automatic', 'right', 'confidence_raised'],
    ['automatic', 'wrong', 'retracted'],
    ['automatic', 'outdated', 'ended'],
    ['human_approval', 'right', 'confidence_raised'],
    ['human_approval', 'wrong', 'confidence_lowered'],
    ['human_approval', 'outdated', 'confidence_lowered'],
  ] as const)('under %s, answers %s with 201 and the follow-up %s', async (policy, signal, followUp) => {
    const session = await createSession(withPredicatePolicy(TEST_DOMAIN, PREDICATE, policy));

    const response = await session.send('billing', `${session.factId}/feedback`, { signal });
    const body = GiveFeedbackOutputSchema.parse(await response.json());

    expect([response.status, body.follow_up]).toEqual([201, followUp]);
    expect((await session.listFeedback()).map((given) => given.id)).toEqual([body.feedback_id]);
  });

  it('names the caller in the history of a fact its feedback retracted', async () => {
    const session = await createSession();

    await session.send('billing', `${session.factId}/feedback`, { signal: 'wrong' });
    const history = FactHistoryOutputSchema.parse(
      await (await session.send('billing', `${session.factId}/history`)).json(),
    );

    expect(history.entries[0]?.changes.map((change) => [change.action, change.caller_id])).toContainEqual([
      'fact.invalidated',
      'c-billing',
    ]);
  });

  it('leaves a fact it ended hidden from a caller who could not read it before (ADR 0048)', async () => {
    const session = await createSession();
    await session.send('billing', `${session.factId}/feedback`, { signal: 'outdated', comment: 'It moved.' });
    const facts = await session.store.listFacts({
      namespace: NAMESPACE,
      subjectEntityId: null,
      predicate: null,
      touchingEntityIds: null,
      supersededByFactId: null,
      time: 'live',
      limit: 10,
      access: null,
    });
    const endedFactId = facts.ok ? facts.value[0]?.fact.id : undefined;

    const forSales = await session.send('sales', `${endedFactId}/history`);
    const forBilling = await session.send('billing', `${endedFactId}/history`);

    expect([forSales.status, forBilling.status]).toEqual([404, 200]);
  });

  it('labels the comment on a labelled fact as the fact is', async () => {
    const session = await createSession();

    await session.send('billing', `${session.factId}/feedback`, { signal: 'right', comment: 'Checked.' });

    const [given] = await session.listFeedback();
    const source = await session.store.getSource({ namespace: NAMESPACE, sourceId: given?.sourceId ?? '' });
    expect(source.ok && source.value?.accessLabel).toBe(LABEL);
  });

  it('keeps the comment as the source of the feedback', async () => {
    const session = await createSession();

    await session.send('billing', `${session.factId}/feedback`, {
      signal: 'right',
      comment: 'Checked on the invented server.',
    });

    const [given] = await session.listFeedback();
    const source = await session.store.getSource({ namespace: NAMESPACE, sourceId: given?.sourceId ?? '' });
    expect(source.ok && source.value?.content).toBe('Checked on the invented server.');
  });

  it('answers a fact the caller may not read as one that does not exist, and records nothing', async () => {
    const session = await createSession();
    const body = { signal: 'wrong', comment: 'This is wrong.' };

    const unreadable = await session.send('sales', `${session.factId}/feedback`, body);
    const missing = await session.send('sales', 'no-such-fact/feedback', body);

    expect([unreadable.status, await codeOf(unreadable)]).toEqual([404, 'not_found']);
    expect([missing.status, await codeOf(missing)]).toEqual([404, 'not_found']);
    expect(await session.listFeedback()).toEqual([]);
  });

  it.each([
    ['no signal', {}],
    ['an unknown signal', { signal: 'maybe' }],
    ['an empty comment', { signal: 'right', comment: '' }],
    ['a comment over 1,000 characters', { signal: 'right', comment: 'x'.repeat(1001) }],
  ])('answers 400 for %s', async (_, body) => {
    const session = await createSession();

    const response = await session.send('billing', `${session.factId}/feedback`, body);

    expect([response.status, await codeOf(response)]).toEqual([400, 'invalid_input']);
    expect(await session.listFeedback()).toEqual([]);
  });
});
