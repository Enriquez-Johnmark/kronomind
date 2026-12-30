// The customer support domain (FL-150). Every customer, rule and answer below is invented.
import { chooseCorrectionPolicy, createTestDeps, DomainSchema } from '@kronomind/core';
import { recordStructuredFacts, type StructuredFactInput } from '@kronomind/graph-rag';
import { describe, expect, it } from 'vitest';
import { customerSupportDomain } from './customer-support-domain.ts';

/** A value stated about an entity of an invented support desk, from no date on. */
function stated(type: string, name: string, predicate: string, value: string): StructuredFactInput {
  return {
    subject: { type, name },
    predicate,
    object: { kind: 'value', value },
    statement: `${name}: ${value}.`,
    confidence: 0.9,
    validFrom: null,
    validTo: null,
  };
}

/** Records two facts one after the other, and says how the second was answered. */
async function recordBoth(first: StructuredFactInput, second: StructuredFactInput): Promise<string> {
  const deps = createTestDeps({ now: '2026-06-01', domain: customerSupportDomain });
  const input = {
    namespace: 'support:example-co',
    source: { kind: 'document', locator: null, version: null },
    trigger: 'agent',
  } as const;
  const stored = await recordStructuredFacts(deps, { ...input, facts: [first] });
  if (!stored.ok) throw new Error(stored.error.message);
  const answered = await recordStructuredFacts(deps, { ...input, facts: [second] });
  return answered.ok ? 'recorded' : answered.error.code;
}

describe('the customer support domain', () => {
  it('is a valid domain', () => {
    expect(DomainSchema.safeParse(customerSupportDomain).success).toBe(true);
  });

  it.each([
    ['works_at', 'automatic'],
    ['has_answer', 'automatic'],
    ['has_terms', 'human_approval'],
  ])('changes a fact of %s under the policy %s', (predicate, policy) => {
    expect(chooseCorrectionPolicy(customerSupportDomain, predicate)).toBe(policy);
  });

  it('is itself under human approval, the policy that a merge of two customers follows', () => {
    expect(customerSupportDomain.correctionPolicy).toBe('human_approval');
  });

  it('refuses a second answer to one question at an overlapping time as a conflict', async () => {
    const question = 'How do I reset my password?';

    const outcome = await recordBoth(
      stated('question', question, 'has_answer', 'Write to support.'),
      stated('question', question, 'has_answer', 'Use the link on the sign-in page.'),
    );

    expect(outcome).toBe('conflict');
  });

  it('keeps refund terms and shipping terms side by side, each about its own business policy', async () => {
    const outcome = await recordBoth(
      stated('business_policy', 'refunds', 'has_terms', 'within 30 days of delivery'),
      stated('business_policy', 'shipping', 'has_terms', 'free over 50 euros'),
    );

    expect(outcome).toBe('recorded');
  });
});
