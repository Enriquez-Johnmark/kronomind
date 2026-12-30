// FL-156, ADR 0050: the operations themselves hold a predicate's value rule, whoever calls them.
import { describe, expect, it } from 'vitest';
import { createTestDeps, TEST_DOMAIN } from '../create-test-deps.ts';
import type { FactDraft } from './operation-inputs.ts';
import { proposeChange } from './propose-change.ts';
import { recordFacts } from './record-facts.ts';

const CONTEXT = { namespace: 'invented:releases', trigger: 'agent' } as const;
const DOMAIN = {
  ...TEST_DOMAIN,
  predicates: [
    {
      name: 'released_on',
      description: 'The day of a release.',
      cardinality: 'single',
      valueRule: { kind: 'calendar_date' },
    },
  ],
} as const;
const draft = (day: string, isNew: boolean): FactDraft => ({
  fact: {
    subjectEntityId: 'e-shop',
    predicate: 'released_on',
    object: { kind: 'value', value: day },
    statement: `Released on ${day}.`,
    confidence: 1,
    validFrom: null,
    validTo: null,
  },
  newEntities: isNew ? [{ id: 'e-shop', type: 'repository', name: 'shop-api' }] : [],
});

describe('the value rule of a predicate, in the operations', () => {
  it('refuses a draft and a proposal that break it with invalid_input', async () => {
    const deps = createTestDeps({ domain: DOMAIN });
    const source = {
      kind: 'note',
      locator: null,
      version: null,
      content: 'Invented.',
      observedAt: deps.now(),
    };
    const record = (day: string) =>
      recordFacts(deps, {
        ...CONTEXT,
        reasonCode: 'stated',
        source,
        drafts: [draft(day, true)],
        restatedFactIds: [],
      });

    const refused = await record('soon');
    const recorded = await record('2027-01-08');
    const proposed = await proposeChange(deps, {
      ...CONTEXT,
      reasonCode: 'judged_wrong',
      storedFactId: (recorded.ok && recorded.value.factIds[0]) || '',
      supersession: { kind: 'correction' },
      newFact: draft('later', false),
      source,
    });

    expect([refused, proposed].map((result) => (result.ok ? null : result.error.code))).toEqual([
      'invalid_input',
      'invalid_input',
    ]);
    expect(recorded.ok).toBe(true);
  });
});
