import { describe, expect, it } from 'vitest';
import { TEST_DOMAIN } from './create-test-deps.ts';
import { type Domain, DomainSchema } from './domain.ts';
import { findValueProblem } from './value-rule.ts';

const DOMAIN: Domain = {
  ...TEST_DOMAIN,
  predicates: [
    { name: 'due_on', description: 'A date.', cardinality: 'single', valueRule: { kind: 'calendar_date' } },
    {
      name: 'has_status',
      description: 'A state.',
      cardinality: 'single',
      valueRule: { kind: 'one_of', values: ['open', 'done'] },
    },
    { name: 'said', description: 'Anything.', cardinality: 'multi' },
  ],
};
const value = (text: string) => ({ kind: 'value', value: text }) as const;

describe('findValueProblem', () => {
  it('accepts a day that exists, and refuses any other text, with what is accepted', () => {
    expect(findValueProblem(DOMAIN, { predicate: 'due_on', object: value('2027-01-08') })).toBeNull();
    expect(findValueProblem(DOMAIN, { predicate: 'due_on', object: value('2028-02-29') })).toBeNull();
    for (const refused of [
      '2027-02-30',
      '2027-02-29',
      '2027-1-8',
      'next Friday',
      '2027-01-08T00:00:00.000Z',
    ]) {
      expect(findValueProblem(DOMAIN, { predicate: 'due_on', object: value(refused) }), refused).toBe(
        `The predicate "due_on" takes a calendar date written as 2026-03-15, and "${refused}" was given.`,
      );
    }
  });

  it('accepts a value of the list as it is written, and refuses any other', () => {
    expect(findValueProblem(DOMAIN, { predicate: 'has_status', object: value('done') })).toBeNull();
    expect(findValueProblem(DOMAIN, { predicate: 'has_status', object: value('Done') })).toContain(
      'one of these values: open, done',
    );
    expect(findValueProblem(DOMAIN, { predicate: 'has_status', object: value('completed') })).not.toBeNull();
  });

  it('refuses an entity and a value with a unit where there is a rule', () => {
    expect(findValueProblem(DOMAIN, { predicate: 'due_on', object: { kind: 'entity' } })).toContain(
      'an entity was given',
    );
    expect(
      findValueProblem(DOMAIN, { predicate: 'has_status', object: { ...value('done'), unit: 'd' } }),
    ).toContain('the unit "d"');
  });

  it('accepts everything where there is no rule', () => {
    expect(findValueProblem(DOMAIN, { predicate: 'said', object: value('anything') })).toBeNull();
    expect(findValueProblem(DOMAIN, { predicate: 'said', object: { kind: 'entity' } })).toBeNull();
    expect(findValueProblem(DOMAIN, { predicate: 'unknown', object: value('anything') })).toBeNull();
  });

  it('is part of a domain only when it is a rule the check knows', () => {
    const withRule = (valueRule: unknown) =>
      DomainSchema.safeParse({
        ...TEST_DOMAIN,
        predicates: [{ name: 'p', description: 'P.', cardinality: 'single', valueRule }],
      }).success;

    expect(withRule({ kind: 'calendar_date' })).toBe(true);
    expect(withRule({ kind: 'one_of', values: ['a'] })).toBe(true);
    expect(withRule({ kind: 'one_of', values: [] })).toBe(false);
    expect(withRule({ kind: 'number' })).toBe(false);
  });
});

describe('the due list of a domain', () => {
  const dueList = {
    entityType: 'repository',
    datePredicate: 'due_on',
    statePredicate: 'has_status',
    finishedStates: ['done'],
  };
  const accepts = (changes: object) =>
    DomainSchema.safeParse({ ...DOMAIN, dueList: { ...dueList, ...changes } }).success;

  it('names an entity type of the domain, a predicate that takes a day and one that takes each finished state', () => {
    expect(accepts({})).toBe(true);
    expect(accepts({ entityType: 'ghost' })).toBe(false);
    expect(accepts({ datePredicate: 'said' })).toBe(false);
    expect(accepts({ datePredicate: 'has_status' })).toBe(false);
    expect(accepts({ statePredicate: 'said' })).toBe(false);
    expect(accepts({ finishedStates: ['done', 'completed'] })).toBe(false);
  });
});
