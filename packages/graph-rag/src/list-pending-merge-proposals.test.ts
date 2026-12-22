// FL-137, ADR 0042: the pending merge proposals of a namespace, with both entities, for a caller.
// Every patient and caller here is invented.
import {
  createTestCaller,
  createTestDeps,
  type OperationDeps,
  proposeEntityMerge,
  recordFacts,
  rejectEntityMergeProposal,
} from '@kronomind/core';
import { describe, expect, it } from 'vitest';
import { listPendingMergeProposals } from './list-pending-merge-proposals.ts';

const NAMESPACE = 'patients:invented';

/** Two invented patients and a third entity, and a merge proposal for each of two pairs. */
async function createMemory(): Promise<{
  readonly deps: OperationDeps;
  readonly proposalIds: readonly string[];
}> {
  const deps = createTestDeps({ now: '2026-06-01' });
  for (const [id, name] of [
    ['e-patient-a', 'Invented Patient A'],
    ['e-patient-a2', 'Invented Patient A.'],
    ['e-patient-b', 'Invented Patient B'],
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
  }
  const proposalIds: string[] = [];
  for (const [fromEntityId, intoEntityId] of [
    ['e-patient-a2', 'e-patient-a'],
    ['e-patient-b', 'e-patient-a'],
  ] as const) {
    const proposed = await proposeEntityMerge(deps, {
      namespace: NAMESPACE,
      trigger: 'maintenance',
      reasonCode: 'same_entity',
      fromEntityId,
      intoEntityId,
    });
    if (!proposed.ok) throw new Error(proposed.error.message);
    proposalIds.push(proposed.value.proposalId);
  }
  return { deps, proposalIds };
}

describe('listPendingMergeProposals', () => {
  it('lists each pending merge proposal with both entities, and leaves out a decided one', async () => {
    const { deps, proposalIds } = await createMemory();
    const [, rejectedId] = proposalIds;
    if (rejectedId === undefined) throw new Error('No second proposal.');
    await rejectEntityMergeProposal(deps, {
      namespace: NAMESPACE,
      proposalId: rejectedId,
      trigger: 'person',
    });

    const listed = await listPendingMergeProposals(deps, { namespace: NAMESPACE });

    if (!listed.ok) throw new Error(listed.error.message);
    expect(
      listed.value.proposals.map(({ proposal, fromEntity, intoEntity }) => [
        proposal.id,
        fromEntity.name,
        intoEntity.name,
      ]),
    ).toEqual([[proposalIds[0], 'Invented Patient A.', 'Invented Patient A']]);
  });

  it('records the list as a read of the caller, naming no fact', async () => {
    const { deps } = await createMemory();
    const caller = await createTestCaller(deps.store, { namespace: NAMESPACE, accessLabels: [] });

    const listed = await listPendingMergeProposals({ ...deps, caller }, { namespace: NAMESPACE });
    const reads = await deps.store.listReadRecords({
      namespace: NAMESPACE,
      callerId: caller.id,
      factId: null,
      readFrom: null,
      readUntil: null,
      limit: 10,
    });

    expect(listed.ok).toBe(true);
    expect(reads.ok && reads.value.map((read) => [read.kind, read.outcome, read.factIds])).toEqual([
      ['list_proposals', 'ok', []],
    ]);
  });
});
