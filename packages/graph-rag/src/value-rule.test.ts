// FL-156, ADR 0050: every use case that writes a fact holds its predicate's value rule.
import {
  createTestDeps,
  type Domain,
  type MemoryStore,
  type OperationDeps,
  TEST_DOMAIN,
} from '@kronomind/core';
import { describe, expect, it } from 'vitest';
import { changeFact } from './change-fact.ts';
import { recordStructuredFacts } from './record-structured-facts.ts';
import { remember } from './remember.ts';
import type { StructuredFactInput } from './structured-fact-input.ts';

const NAMESPACE = 'invented:releases';
const SOURCE = { kind: 'agent_note', locator: null, version: null } as const;
const domainWith = (correctionPolicy: Domain['correctionPolicy']): Domain => ({
  ...TEST_DOMAIN,
  correctionPolicy,
  predicates: [
    {
      name: 'released_on',
      description: 'The day of a release.',
      cardinality: 'single',
      valueRule: { kind: 'calendar_date' },
    },
    { name: 'depends_on', description: 'A dependency.', cardinality: 'multi' },
  ],
});

function releasedOn(day: string): StructuredFactInput {
  return {
    subject: { type: 'repository', name: 'shop-api' },
    predicate: 'released_on',
    object: { kind: 'value', value: day },
    statement: `shop-api was released on ${day}.`,
    confidence: 1,
    validFrom: null,
    validTo: null,
  };
}

const record = (deps: OperationDeps, ...facts: readonly StructuredFactInput[]) =>
  recordStructuredFacts(deps, { namespace: NAMESPACE, facts, source: SOURCE, trigger: 'agent' });

async function listStatements(store: MemoryStore): Promise<string[]> {
  const listed = await store.listFacts({
    namespace: NAMESPACE,
    subjectEntityId: null,
    predicate: null,
    touchingEntityIds: null,
    supersededByFactId: null,
    time: 'all',
    limit: 10,
    access: null,
  });
  if (!listed.ok) throw new Error(listed.error.message);
  return listed.value.map(({ fact }) => fact.statement);
}

describe('the value rule of a predicate', () => {
  it('refuses a given fact that breaks it, says what is accepted, and records none of the call', async () => {
    const deps = createTestDeps({ domain: domainWith('automatic') });

    const refused = await record(deps, releasedOn('2027-01-08'), {
      ...releasedOn('8 January'),
      subject: { type: 'repository', name: 'other' },
    });

    expect(refused.ok ? null : refused.error).toMatchObject({
      code: 'invalid_input',
      message:
        'Fact 2: The predicate "released_on" takes a calendar date written as 2026-03-15, and "8 January" was given.',
    });
    expect(await listStatements(deps.store)).toEqual([]);
  });

  it('skips a fact read from a text that breaks it, and records the others', async () => {
    const fact = (predicate: string, object: unknown, statement: string) => ({
      subject: { type: 'repository', name: 'shop-api' },
      predicate,
      object,
      statement,
      confidence: 1,
      valid_from: null,
      valid_to: null,
    });
    const deps = createTestDeps({
      domain: domainWith('automatic'),
      llmResponses: [
        {
          facts: [
            fact('released_on', { value: 'next Friday' }, 'shop-api is released next Friday.'),
            fact('depends_on', { type: 'dependency', name: 'zod' }, 'shop-api depends on zod.'),
          ],
        },
        { facts: [fact('released_on', { value: '2027-02-30' }, 'shop-api is released on 30 February.')] },
      ],
    });
    const text = { namespace: NAMESPACE, text: 'Invented.', source: SOURCE, trigger: 'agent' } as const;

    const some = await remember(deps, text);
    const none = await remember(deps, text);

    expect(some.ok && some.value.facts.map(({ fact: recorded }) => recorded.statement)).toEqual([
      'shop-api depends on zod.',
    ]);
    expect(some.ok && some.value.skipped).toEqual([
      {
        statement: 'shop-api is released next Friday.',
        reason: 'value_not_accepted',
        conflictingFactIds: [],
        proposalId: null,
      },
    ]);
    expect(none.ok && [none.value.facts, none.value.skipped.map(({ reason }) => reason)]).toEqual([
      [],
      ['value_not_accepted'],
    ]);
    expect(await listStatements(deps.store)).toEqual(['shop-api depends on zod.']);
  });

  it.each(['automatic', 'human_approval'] as const)(
    'refuses a replacement that breaks it, under the policy %s, and stores no proposal',
    async (policy) => {
      const deps = createTestDeps({ domain: domainWith(policy) });
      const recorded = await record(deps, releasedOn('2027-01-08'));
      if (!recorded.ok) throw new Error(recorded.error.message);
      const factId = recorded.value.facts[0]?.fact.id ?? '';

      const refused = await changeFact(deps, {
        namespace: NAMESPACE,
        factId,
        because: 'was_wrong',
        endedAt: null,
        explanation: 'It moved.',
        replacement: releasedOn('soon'),
        trigger: 'agent',
      });

      expect(refused.ok ? null : refused.error.code).toBe('invalid_input');
      expect(await listStatements(deps.store)).toEqual(['shop-api was released on 2027-01-08.']);
      expect(await deps.store.listPendingProposals({ namespace: NAMESPACE, access: null })).toEqual({
        ok: true,
        value: [],
      });
    },
  );
});
