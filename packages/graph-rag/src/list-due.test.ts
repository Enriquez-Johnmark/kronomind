import { createTestDeps, type Domain, TEST_DOMAIN, toTimestamp } from '@kronomind/core';
import { describe, expect, it } from 'vitest';
import { listDue } from './list-due.ts';
import { recordStructuredFacts } from './record-structured-facts.ts';
import type { StructuredFactInput } from './structured-fact-input.ts';

const NAMESPACE = 'invented:releases';
/** A domain where a release can be due: the use case knows no domain of the adapters. */
const DOMAIN: Domain = {
  ...TEST_DOMAIN,
  entityTypes: ['release', 'repository'],
  predicates: [
    {
      name: 'planned_for',
      description: 'A day.',
      cardinality: 'single',
      valueRule: { kind: 'calendar_date' },
    },
    {
      name: 'has_state',
      description: 'A state.',
      cardinality: 'single',
      valueRule: { kind: 'one_of', values: ['open', 'shipped'] },
    },
    { name: 'is_release_of', description: 'A repository.', cardinality: 'multi' },
  ],
  dueList: {
    entityType: 'release',
    datePredicate: 'planned_for',
    statePredicate: 'has_state',
    finishedStates: ['shipped'],
  },
};

const about = (
  name: string,
  predicate: string,
  object: StructuredFactInput['object'],
): StructuredFactInput => ({
  subject: { type: 'release', name },
  predicate,
  object,
  statement: `${name} ${predicate}.`,
  confidence: 1,
  validFrom: null,
  validTo: null,
});
const planned = (name: string, day: string) => about(name, 'planned_for', { kind: 'value', value: day });
const state = (name: string, value: string) => about(name, 'has_state', { kind: 'value', value });
const of = (name: string) =>
  about(name, 'is_release_of', { kind: 'entity', type: 'repository', name: 'shop' });

/** Records the facts on 1 January 2027 and lists what is due at a moment. */
async function dueAt(
  now: string,
  facts: readonly StructuredFactInput[],
  options: { until?: string; timeZone?: string } = {},
) {
  const first = createTestDeps({ now: '2027-01-01', domain: DOMAIN });
  const recorded = await recordStructuredFacts(first, {
    namespace: NAMESPACE,
    source: { kind: 'agent_note', locator: null, version: null },
    trigger: 'agent',
    facts,
  });
  if (!recorded.ok) throw new Error(recorded.error.message);
  const listed = await listDue(
    {
      store: first.store,
      domain: DOMAIN,
      now: createTestDeps({ now }).now,
      caller: null,
      ...(options.timeZone === undefined ? {} : { timeZone: options.timeZone }),
    },
    { namespace: NAMESPACE, until: options.until ?? null },
  );
  if (!listed.ok) throw new Error(`${listed.error.code}: ${listed.error.message}`);
  return listed.value;
}
const names = (list: readonly { readonly entity: { readonly name: string } }[]) =>
  list.map(({ entity }) => entity.name);

describe('listDue', () => {
  const FACTS = [
    planned('later', '2027-01-20'),
    planned('friday', '2027-01-08'),
    planned('late', '2027-01-04'),
    planned('shipped late', '2027-01-04'),
    state('shipped late', 'shipped'),
    state('friday', 'open'),
    of('no day'),
    of('no day, shipped'),
    state('no day, shipped', 'shipped'),
  ];

  it('lists what is unfinished and due by today, soonest first, and what has no day apart', async () => {
    const listed = await dueAt('2027-01-08', FACTS);

    expect([listed.today, listed.until]).toEqual(['2027-01-08', '2027-01-08']);
    expect(listed.due.map(({ entity, dueOn, isLate }) => [entity.name, dueOn, isLate])).toEqual([
      ['late', '2027-01-04', true],
      ['friday', '2027-01-08', false],
    ]);
    expect(names(listed.undated)).toEqual(['no day']);
    expect(listed.due[1]?.facts.map(({ fact }) => fact.predicate).sort()).toEqual([
      'has_state',
      'planned_for',
    ]);
  });

  it('goes up to the day given, and not past it', async () => {
    expect(names((await dueAt('2027-01-05', FACTS, { until: '2027-01-20' })).due)).toEqual([
      'late',
      'friday',
      'later',
    ]);
    expect(names((await dueAt('2027-01-05', FACTS, { until: '2027-01-19' })).due)).toEqual([
      'late',
      'friday',
    ]);
  });

  it('calls a thing late from the day after its day, where the owner is', async () => {
    const isLateAt = async (now: string, timeZone?: string) => {
      const options = timeZone === undefined ? {} : { timeZone };
      return (await dueAt(now, [planned('friday', '2027-01-08')], { ...options, until: '2027-01-31' })).due[0]
        ?.isLate;
    };

    expect(await isLateAt('2027-01-08T23:59:59.999Z')).toBe(false);
    expect(await isLateAt('2027-01-09T00:00:00.000Z')).toBe(true);
    // 04:30 on 9 January in UTC is the evening of 8 January in New York.
    expect(await isLateAt('2027-01-09T04:30:00.000Z', 'America/New_York')).toBe(false);
    expect(await isLateAt('2027-01-09T05:00:00.000Z', 'America/New_York')).toBe(true);
  });

  it("knows from the first hour of the owner's day what that day finished", async () => {
    const shipped = { ...state('friday', 'shipped'), validFrom: toTimestamp(new Date('2027-01-08')) };

    // 23:00 on 7 January in UTC is 08:00 on 8 January in Tokyo.
    const listed = await dueAt('2027-01-07T23:00:00.000Z', [planned('friday', '2027-01-04'), shipped], {
      timeZone: 'Asia/Tokyo',
    });

    expect(listed.today).toBe('2027-01-08');
    expect(listed.due).toEqual([]);
  });

  it('returns every one, when there are more than one page of the store holds', async () => {
    const many = Array.from({ length: 1201 }, (_, index) => planned(`release ${index}`, '2027-01-08'));

    const listed = await dueAt('2027-01-08', many);

    expect(new Set(names(listed.due)).size).toBe(1201);
  });

  it('answers invalid_input for a day that does not exist and for a domain with no due list', async () => {
    const deps = { ...createTestDeps({ domain: DOMAIN }), caller: null };

    const noSuchDay = await listDue(deps, { namespace: NAMESPACE, until: '2027-02-30' });
    const noList = await listDue({ ...deps, domain: TEST_DOMAIN }, { namespace: NAMESPACE, until: null });

    expect([noSuchDay, noList].map((result) => (result.ok ? null : result.error.code))).toEqual([
      'invalid_input',
      'invalid_input',
    ]);
  });
});
