// FL-137, ADR 0042: listing merge proposals and deciding proposals through the HTTP API, with no
// network port. Every patient and caller here is invented.
import {
  type Caller,
  createTestDeps,
  digestToken,
  type OperationDeps,
  proposeChange,
  proposeEntityMerge,
  recordFacts,
} from '@kronomind/core';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createApi } from './create-api.ts';

const NAMESPACE = 'patients:invented';
const TOKENS = {
  proposer: `kmt_${'P'.repeat(43)}`,
  approver: `kmt_${'A'.repeat(43)}`,
  other: `kmt_${'O'.repeat(43)}`,
} as const;
type Who = keyof typeof TOKENS;

const ErrorSchema = z.object({ error: z.object({ code: z.string() }) });

/** Stores the three invented callers: two approvers, one of them the proposer, and one that is not. */
async function storeCallers(deps: OperationDeps): Promise<Readonly<Record<Who, Caller>>> {
  const callers: Partial<Record<Who, Caller>> = {};
  for (const who of ['proposer', 'approver', 'other'] as const) {
    const caller: Caller = {
      id: `c-${who}`,
      namespace: NAMESPACE,
      name: `Invented clinician ${who}`,
      accessLabels: [],
      canApprove: who !== 'other',
      createdAt: deps.now(),
      revokedAt: null,
    };
    const created = await deps.store.createCaller({
      caller,
      token: {
        id: `t-${who}`,
        callerId: caller.id,
        namespace: NAMESPACE,
        digest: await digestToken(TOKENS[who]),
        createdAt: deps.now(),
        revokedAt: null,
      },
    });
    if (!created.ok) throw new Error(created.error.message);
    callers[who] = caller;
  }
  const { proposer, approver, other } = callers;
  if (proposer === undefined || approver === undefined || other === undefined)
    throw new Error('A caller is missing.');
  return { proposer, approver, other };
}

/** Records one invented allergy of each of two invented patients, and returns the first fact. */
async function recordTwoPatients(deps: OperationDeps): Promise<string> {
  const factIds: string[] = [];
  for (const [id, name] of [
    ['e-patient-a', 'Invented Patient A'],
    ['e-patient-a2', 'Invented Patient A.'],
  ] as const) {
    const recorded = await recordFacts(deps, {
      namespace: NAMESPACE,
      trigger: 'person',
      reasonCode: 'stated',
      source: {
        kind: 'agent_note',
        locator: null,
        version: null,
        content: 'An invented note.',
        observedAt: deps.now(),
      },
      drafts: [
        {
          fact: {
            subjectEntityId: id,
            predicate: 'depends_on',
            object: { kind: 'value', value: 'penicillin' },
            statement: `${name} is allergic to penicillin.`,
            confidence: 1,
            validFrom: null,
            validTo: null,
          },
          newEntities: [{ id, type: 'repository', name }],
        },
      ],
      restatedFactIds: [],
    });
    if (!recorded.ok) throw new Error(recorded.error.message);
    factIds.push(...recorded.value.factIds);
  }
  const [first] = factIds;
  if (first === undefined) throw new Error('No fact was recorded.');
  return first;
}

/** A session with a proposed retraction made for the proposer's request, and a merge proposal. */
async function createSession() {
  const deps = createTestDeps({ now: '2026-06-01' });
  const callers = await storeCallers(deps);
  const storedFactId = await recordTwoPatients(deps);
  const proposed = await proposeChange(
    { ...deps, caller: callers.proposer },
    {
      namespace: NAMESPACE,
      trigger: 'agent',
      reasonCode: 'judged_ended',
      storedFactId,
      supersession: { kind: 'retraction' },
      newFact: null,
      source: {
        kind: 'agent_note',
        locator: null,
        version: null,
        content: 'An invented correction.',
        observedAt: deps.now(),
      },
    },
  );
  const merge = await proposeEntityMerge(deps, {
    namespace: NAMESPACE,
    trigger: 'maintenance',
    reasonCode: 'same_entity',
    fromEntityId: 'e-patient-a2',
    intoEntityId: 'e-patient-a',
  });
  if (!proposed.ok || !merge.ok) throw new Error('The proposals were not recorded.');
  const app = createApi({ ...deps, log: () => {} });
  const send = (method: 'GET' | 'POST', rest: string, who: Who) =>
    app.request(`/n/${encodeURIComponent(NAMESPACE)}/${rest}`, {
      method,
      headers: { authorization: `Bearer ${TOKENS[who]}` },
    });
  return {
    deps,
    send,
    storedFactId,
    proposalId: proposed.value.proposalId,
    mergeProposalId: merge.value.proposalId,
  };
}

const codeOf = async (response: Response) => ErrorSchema.parse(await response.json()).error.code;

describe('the merge proposals route', () => {
  it('lists each pending merge proposal with both entities to any caller of the namespace', async () => {
    const { send, mergeProposalId } = await createSession();

    const response = await send('GET', 'merge-proposals', 'other');

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      merge_proposals: [
        {
          proposal_id: mergeProposalId,
          proposed_at: '2026-06-01T00:00:00.000Z',
          reason_code: 'same_entity',
          from_entity: { id: 'e-patient-a2', type: 'repository', name: 'Invented Patient A.' },
          into_entity: { id: 'e-patient-a', type: 'repository', name: 'Invented Patient A' },
        },
      ],
    });
  });
});

describe('the routes that decide a proposed change', () => {
  it('approves for an approver who did not propose, and answers with the fact it changed', async () => {
    const { send, proposalId, storedFactId } = await createSession();

    const response = await send('POST', `proposals/${proposalId}/approve`, 'approver');

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ changed_fact_id: storedFactId, new_fact_id: null });
  });

  it('rejects for an approver who did not propose, and answers with the proposal', async () => {
    const { send, proposalId } = await createSession();

    const response = await send('POST', `proposals/${proposalId}/reject`, 'approver');

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ proposal_id: proposalId, decision: 'rejected' });
  });
});

describe('the routes that decide a merge proposal', () => {
  it('approves for an approver, and answers with the merge', async () => {
    const { deps, send, mergeProposalId } = await createSession();

    const response = await send('POST', `merge-proposals/${mergeProposalId}/approve`, 'approver');
    const merges = await deps.store.listEntityMerges({ namespace: NAMESPACE });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      merge_id: merges.ok ? merges.value[0]?.id : null,
    });
  });

  it('rejects for an approver, and answers with the proposal', async () => {
    const { send, mergeProposalId } = await createSession();

    const response = await send('POST', `merge-proposals/${mergeProposalId}/reject`, 'approver');

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ proposal_id: mergeProposalId, decision: 'rejected' });
  });
});

/** Each decision route, by the kind of proposal it decides and the decision. */
const DECISIONS = [
  ['proposals', 'approve'],
  ['proposals', 'reject'],
  ['merge-proposals', 'approve'],
  ['merge-proposals', 'reject'],
] as const;
type Kind = (typeof DECISIONS)[number][0];
const idOf = (session: Awaited<ReturnType<typeof createSession>>, kind: Kind) =>
  kind === 'proposals' ? session.proposalId : session.mergeProposalId;

describe.each(DECISIONS)('POST %s/<id>/%s', (kind, decision) => {
  it('answers a caller that is not an approver with 403 forbidden', async () => {
    const session = await createSession();

    const response = await session.send('POST', `${kind}/${idOf(session, kind)}/${decision}`, 'other');

    expect(response.status).toBe(403);
    expect(await codeOf(response)).toBe('forbidden');
  });

  it('answers 404 for a proposal that does not exist', async () => {
    const session = await createSession();

    const response = await session.send('POST', `${kind}/no-such-proposal/${decision}`, 'approver');

    expect(response.status).toBe(404);
  });

  it('answers 409 for a proposal already decided', async () => {
    const session = await createSession();
    await session.send('POST', `${kind}/${idOf(session, kind)}/reject`, 'approver');

    const response = await session.send('POST', `${kind}/${idOf(session, kind)}/${decision}`, 'approver');

    expect(response.status).toBe(409);
  });
});

describe('POST proposals/<id>/approve and reject by the proposer', () => {
  it.each(['approve', 'reject'] as const)(
    'answers %s by the approver whose request made the proposal with 403',
    async (decision) => {
      const session = await createSession();

      const response = await session.send('POST', `proposals/${session.proposalId}/${decision}`, 'proposer');

      expect(response.status).toBe(403);
      expect(await codeOf(response)).toBe('forbidden');
    },
  );
});
