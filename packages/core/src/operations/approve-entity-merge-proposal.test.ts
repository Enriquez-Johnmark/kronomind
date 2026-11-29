import { describe, expect, it } from 'vitest';
import { approveEntityMergeProposal } from './approve-entity-merge-proposal.ts';
import { createTwoPatientMemory, MERGE_NAMESPACE, proposedMergeId } from './merge-proposal-test-memory.ts';
import { rejectEntityMergeProposal } from './reject-entity-merge-proposal.ts';

describe('approveEntityMergeProposal', () => {
  it('merges the pair when a person approves, and marks the proposal approved', async () => {
    const deps = await createTwoPatientMemory();
    const proposalId = await proposedMergeId(deps);

    const approved = await approveEntityMergeProposal(deps, {
      namespace: MERGE_NAMESPACE,
      proposalId,
      trigger: 'person',
    });
    const merges = await deps.store.listEntityMerges({ namespace: MERGE_NAMESPACE });
    const proposals = await deps.store.listEntityMergeProposals({ namespace: MERGE_NAMESPACE });

    expect(approved.ok).toBe(true);
    expect(
      merges.ok && merges.value.map(({ fromEntityId, intoEntityId }) => [fromEntityId, intoEntityId]),
    ).toEqual([['e-patient-a2', 'e-patient-a']]);
    expect(proposals.ok && proposals.value.map(({ state }) => state)).toEqual(['approved']);
  });

  it('refuses a decision by anyone but a person', async () => {
    const deps = await createTwoPatientMemory();
    const proposalId = await proposedMergeId(deps);

    const byAgent = await approveEntityMergeProposal(deps, {
      namespace: MERGE_NAMESPACE,
      proposalId,
      trigger: 'agent',
    });

    expect(byAgent.ok ? null : byAgent.error.code).toBe('invalid_input');
  });

  it('refuses to approve a proposal already decided', async () => {
    const deps = await createTwoPatientMemory();
    const proposalId = await proposedMergeId(deps);
    await rejectEntityMergeProposal(deps, { namespace: MERGE_NAMESPACE, proposalId, trigger: 'person' });

    const again = await approveEntityMergeProposal(deps, {
      namespace: MERGE_NAMESPACE,
      proposalId,
      trigger: 'person',
    });

    expect(again.ok ? null : again.error.code).toBe('already_exists');
  });
});
