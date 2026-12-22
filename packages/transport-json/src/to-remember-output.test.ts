import { describe, expect, it } from 'vitest';
import { RememberOutputSchema, toRememberOutput } from './to-remember-output.ts';

describe('toRememberOutput', () => {
  it('gives each skipped fact its reason, the facts in the way and the proposal stored in its place', () => {
    const output = toRememberOutput({
      facts: [],
      skipped: [
        {
          statement: 'Invented Patient A takes metformin 1000 mg twice daily.',
          reason: 'proposal_stored',
          conflictingFactIds: ['f-500'],
          proposalId: 'p-1',
        },
      ],
    });

    expect(RememberOutputSchema.parse(output).skipped).toEqual([
      {
        statement: 'Invented Patient A takes metformin 1000 mg twice daily.',
        reason: 'proposal_stored',
        conflicting_fact_ids: ['f-500'],
        proposal_id: 'p-1',
      },
    ]);
  });
});
