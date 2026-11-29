import { describe, expect, it } from 'vitest';
import { createTwoPatientMemory, MERGE_NAMESPACE, proposedMergeId } from './merge-proposal-test-memory.ts';
import { rejectEntityMergeProposal } from './reject-entity-merge-proposal.ts';

describe('rejectEntityMergeProposal', () => {
  it('marks the proposal rejected and merges nothing', async () => {
    const deps = await createTwoPatientMemory();
    const proposalId = await proposedMergeId(deps);

    const rejected = await rejectEntityMergeProposal(deps, {
      namespace: MERGE_NAMESPACE,
      proposalId,
      trigger: 'person',
    });
    const merges = await deps.store.listEntityMerges({ namespace: MERGE_NAMESPACE });
    const proposals = await deps.store.listEntityMergeProposals({ namespace: MERGE_NAMESPACE });

    expect(rejected.ok).toBe(true);
    expect(merges.ok && merges.value).toEqual([]);
    expect(proposals.ok && proposals.value.map(({ state }) => state)).toEqual(['rejected']);
  });

  it('answers not_found for a proposal never made', async () => {
    const deps = await createTwoPatientMemory();

    const unknown = await rejectEntityMergeProposal(deps, {
      namespace: MERGE_NAMESPACE,
      proposalId: 'mp-unknown',
      trigger: 'person',
    });

    expect(unknown.ok ? null : unknown.error.code).toBe('not_found');
  });
});
