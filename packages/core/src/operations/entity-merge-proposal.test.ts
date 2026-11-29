// The merge proposal operations of FL-117 (ADR 0037), on an in-memory store.
import { describe, expect, it } from 'vitest';
import { createTestDeps } from '../create-test-deps.ts';
import type { OperationDeps } from '../operation-deps.ts';
import { approveEntityMergeProposal } from './approve-entity-merge-proposal.ts';
import { proposeEntityMerge } from './propose-entity-merge.ts';
import { recordFacts } from './record-facts.ts';
import { rejectEntityMergeProposal } from './reject-entity-merge-proposal.ts';

const NAMESPACE = 'patients:invented';

/** Two entities for one invented patient, each with one fact. */
async function recordTwoPatients(deps: OperationDeps): Promise<void> {
  for (const [id, value] of [
    ['e-patient-a', 'penicillin'],
    ['e-patient-a2', 'latex'],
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
            object: { kind: 'value', value },
            statement: `Invented Patient A is allergic to ${value}.`,
            confidence: 1,
            validFrom: null,
            validTo: null,
          },
          newEntities: [
            {
              id,
              type: 'repository',
              name: id === 'e-patient-a' ? 'Invented Patient A' : 'Invented Patient A.',
            },
          ],
        },
      ],
      restatedFactIds: [],
    });
    if (!recorded.ok) throw new Error(recorded.error.message);
  }
}

const propose = (deps: OperationDeps) =>
  proposeEntityMerge(deps, {
    namespace: NAMESPACE,
    trigger: 'maintenance',
    reasonCode: 'same_entity',
    fromEntityId: 'e-patient-a2',
    intoEntityId: 'e-patient-a',
  });

describe('the merge proposal operations', () => {
  it('proposes a merge that changes nothing until a person approves it, and then merges the pair', async () => {
    const deps = createTestDeps({ now: '2026-06-01' });
    await recordTwoPatients(deps);

    const proposed = await propose(deps);
    const before = await deps.store.listEntityMerges({ namespace: NAMESPACE });
    const approved = await approveEntityMergeProposal(deps, {
      namespace: NAMESPACE,
      proposalId: proposed.ok ? proposed.value.proposalId : '',
      trigger: 'person',
    });
    const after = await deps.store.listEntityMerges({ namespace: NAMESPACE });
    const proposals = await deps.store.listEntityMergeProposals({ namespace: NAMESPACE });

    expect(before.ok && before.value).toEqual([]);
    expect(approved.ok).toBe(true);
    expect(
      after.ok && after.value.map(({ fromEntityId, intoEntityId }) => [fromEntityId, intoEntityId]),
    ).toEqual([['e-patient-a2', 'e-patient-a']]);
    expect(proposals.ok && proposals.value.map(({ state }) => state)).toEqual(['approved']);
  });

  it('rejects a proposal without merging, and refuses to decide it again', async () => {
    const deps = createTestDeps({ now: '2026-06-01' });
    await recordTwoPatients(deps);
    const proposed = await propose(deps);
    const proposalId = proposed.ok ? proposed.value.proposalId : '';

    const rejected = await rejectEntityMergeProposal(deps, {
      namespace: NAMESPACE,
      proposalId,
      trigger: 'person',
    });
    const again = await approveEntityMergeProposal(deps, {
      namespace: NAMESPACE,
      proposalId,
      trigger: 'person',
    });
    const merges = await deps.store.listEntityMerges({ namespace: NAMESPACE });

    expect(rejected.ok).toBe(true);
    expect(again.ok ? null : again.error.code).toBe('already_exists');
    expect(merges.ok && merges.value).toEqual([]);
  });

  it('lets only a person decide, and refuses a proposal never made and a merge of an entity with itself', async () => {
    const deps = createTestDeps({ now: '2026-06-01' });
    await recordTwoPatients(deps);
    const proposed = await propose(deps);
    const proposalId = proposed.ok ? proposed.value.proposalId : '';

    const byAgent = await approveEntityMergeProposal(deps, {
      namespace: NAMESPACE,
      proposalId,
      trigger: 'agent',
    });
    const unknown = await rejectEntityMergeProposal(deps, {
      namespace: NAMESPACE,
      proposalId: 'mp-unknown',
      trigger: 'person',
    });
    const itself = await proposeEntityMerge(deps, {
      namespace: NAMESPACE,
      trigger: 'maintenance',
      reasonCode: 'same_entity',
      fromEntityId: 'e-patient-a',
      intoEntityId: 'e-patient-a',
    });

    expect([byAgent, unknown, itself].map((result) => (result.ok ? null : result.error.code))).toEqual([
      'invalid_input',
      'not_found',
      'invalid_input',
    ]);
  });
});
