// The personal business domain (FL-158). Every person, company and note below is invented.
import { chooseCorrectionPolicy, createTestDeps, DomainSchema, type OperationDeps } from '@kronomind/core';
import { recordStructuredFacts, type StructuredFactInput } from '@kronomind/graph-rag';
import { describe, expect, it } from 'vitest';
import { personalBusinessDomain } from './personal-business-domain.ts';

const NAMESPACE = 'notes:invented';

function fact(
  subject: StructuredFactInput['subject'],
  predicate: string,
  object: StructuredFactInput['object'],
): StructuredFactInput {
  return {
    subject,
    predicate,
    object,
    statement: 'Invented.',
    confidence: 0.9,
    validFrom: null,
    validTo: null,
  };
}
const value = (text: string) => ({ kind: 'value', value: text }) as const;
const QUOTE = { type: 'commitment', name: 'Northwind website quote' } as const;

/** Records one fact, and says how it was answered. */
async function record(deps: OperationDeps, given: StructuredFactInput): Promise<string> {
  const answered = await recordStructuredFacts(deps, {
    namespace: NAMESPACE,
    source: { kind: 'agent_note', locator: null, version: null },
    trigger: 'agent',
    facts: [given],
  });
  return answered.ok ? 'recorded' : answered.error.code;
}

describe('the personal business domain', () => {
  it('is a valid domain', () => {
    expect(DomainSchema.safeParse(personalBusinessDomain).success).toBe(true);
  });

  it('changes every fact at once, and holds a merge of two entities for a person', () => {
    for (const { name } of personalBusinessDomain.predicates) {
      expect(chooseCorrectionPolicy(personalBusinessDomain, name), name).toBe('automatic');
    }
    expect(personalBusinessDomain.correctionPolicy).toBe('human_approval');
  });

  it.each([
    ['due_on', '2027-01-08', 'recorded'],
    ['due_on', '2027-02-30', 'invalid_input'],
    ['due_on', 'Friday', 'invalid_input'],
    ['has_status', 'done', 'recorded'],
    ['has_status', 'completed', 'invalid_input'],
  ])('answers a commitment that %s "%s" with %s', async (predicate, text, answer) => {
    const deps = createTestDeps({ domain: personalBusinessDomain });

    expect(await record(deps, fact(QUOTE, predicate, value(text)))).toBe(answer);
  });

  it('keeps a person and a company of one name apart', async () => {
    const deps = createTestDeps({ domain: personalBusinessDomain });
    const company = { type: 'company', name: 'Avery Stone' } as const;

    await record(
      deps,
      fact({ type: 'person', name: 'Avery Stone' }, 'works_at', { kind: 'entity', ...company }),
    );

    const found = await deps.store.findEntities({ namespace: NAMESPACE, name: 'Avery Stone', type: null });
    expect(found.ok && found.value.map(({ type }) => type).sort()).toEqual(['company', 'person']);
  });

  it('tells the model what is a commitment, who the writer is and how things are named', () => {
    const { extractionInstructions } = personalBusinessDomain;

    for (const rule of [
      'The writer of the note is the person "Me"',
      'Name a person by the fullest name in the note',
      'is not a commitment: extract nothing about it',
      'Never put the name of a person in the name of a commitment or a deal',
    ]) {
      expect(extractionInstructions).toContain(rule);
    }
  });
});
