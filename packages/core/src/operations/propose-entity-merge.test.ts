import { describe, expect, it } from 'vitest';
import { createTwoPatientMemory, MERGE_NAMESPACE, proposeTheMerge } from './merge-proposal-test-memory.ts';
import { proposeEntityMerge } from './propose-entity-merge.ts';

describe('proposeEntityMerge', () => {
  it('stores a pending proposal and merges nothing', async () => {
    const deps = await createTwoPatientMemory();

    const proposed = await proposeTheMerge(deps);
    const merges = await deps.store.listEntityMerges({ namespace: MERGE_NAMESPACE });
    const proposals = await deps.store.listEntityMergeProposals({ namespace: MERGE_NAMESPACE });

    expect(proposed.ok).toBe(true);
    expect(merges.ok && merges.value).toEqual([]);
    expect(proposals.ok && proposals.value.map(({ state }) => state)).toEqual(['pending']);
  });

  it('refuses to propose merging an entity with itself', async () => {
    const deps = await createTwoPatientMemory();

    const itself = await proposeEntityMerge(deps, {
      namespace: MERGE_NAMESPACE,
      trigger: 'maintenance',
      reasonCode: 'same_entity',
      fromEntityId: 'e-patient-a',
      intoEntityId: 'e-patient-a',
    });

    expect(itself.ok ? null : itself.error.code).toBe('invalid_input');
  });
});
