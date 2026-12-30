import { describe, expect, it } from 'vitest';
import { chooseCorrectionPolicy } from './choose-correction-policy.ts';
import { TEST_DOMAIN, withPredicatePolicy } from './create-test-deps.ts';

const PREDICATE = 'uses_database_version';

describe('chooseCorrectionPolicy', () => {
  it.each(['automatic', 'human_approval'] as const)(
    "gives the domain's policy %s for a predicate that names none",
    (correctionPolicy) => {
      expect(chooseCorrectionPolicy({ ...TEST_DOMAIN, correctionPolicy }, PREDICATE)).toBe(correctionPolicy);
    },
  );

  it.each([
    ['automatic', 'human_approval'],
    ['human_approval', 'automatic'],
  ] as const)("gives the predicate's own policy when the domain is %s and it is %s", (domainPolicy, own) => {
    const domain = withPredicatePolicy({ ...TEST_DOMAIN, correctionPolicy: domainPolicy }, PREDICATE, own);

    expect(chooseCorrectionPolicy(domain, PREDICATE)).toBe(own);
  });

  it("gives the domain's policy for another predicate than the one that names its own", () => {
    const domain = withPredicatePolicy(TEST_DOMAIN, PREDICATE, 'human_approval');

    expect(chooseCorrectionPolicy(domain, 'depends_on')).toBe('automatic');
  });
});
