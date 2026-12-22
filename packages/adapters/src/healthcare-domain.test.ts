import { createTestDeps, DomainSchema } from '@kronomind/core';
import { recordStructuredFacts, type StructuredFactInput } from '@kronomind/graph-rag';
import { describe, expect, it } from 'vitest';
import { healthcareDomain } from './healthcare-domain.ts';

/** A dose of an invented patient's use of metformin, from no date on. */
function dose(value: string): StructuredFactInput {
  return {
    subject: { type: 'medication_use', name: 'Patient/invented-a metformin' },
    predicate: 'dosed_as',
    object: { kind: 'value', value },
    statement: `Invented Patient A takes metformin ${value}.`,
    confidence: 0.9,
    validFrom: null,
    validTo: null,
  };
}

describe('the healthcare domain', () => {
  it('is a valid domain', () => {
    expect(DomainSchema.safeParse(healthcareDomain).success).toBe(true);
  });

  it('holds every change to a stored fact for a person to approve', () => {
    expect(healthcareDomain.correctionPolicy).toBe('human_approval');
  });

  it('refuses a second dose of one medication use at an overlapping time as a conflict (ADR 0045)', async () => {
    const deps = createTestDeps({ now: '2026-06-01', domain: healthcareDomain });
    const input = {
      namespace: 'clinic:invented',
      source: { kind: 'document', locator: null, version: null },
      trigger: 'agent',
    } as const;
    await recordStructuredFacts(deps, { ...input, facts: [dose('500 mg twice daily')] });

    const second = await recordStructuredFacts(deps, { ...input, facts: [dose('1000 mg twice daily')] });

    expect(second.ok ? null : second.error.code).toBe('conflict');
  });
});
