import { type FactWithSources, parseDateInput, type Timestamp } from '@kronomind/core';
import type { RememberedFact } from '@kronomind/graph-rag';
import { describe, expect, it } from 'vitest';
import { toRecordedFactOutput } from './to-recorded-fact-output.ts';

function at(date: string): Timestamp {
  const parsed = parseDateInput(date);
  if (!parsed.ok) throw new Error(parsed.error.message);
  return parsed.value;
}

const SOURCE = {
  id: 's-a-1',
  namespace: 'patients:invented',
  kind: 'annotation',
  locator: null,
  version: null,
  content: 'The patient disagrees.',
  contentHash: null,
  purgedAt: null,
  accessLabel: null,
  observedAt: at('2026-02-01'),
  createdAt: at('2026-02-01'),
};

const RESTATED: RememberedFact = {
  fact: {
    id: 'f-1',
    namespace: 'patients:invented',
    subjectEntityId: 'e-patient',
    predicate: 'allergic_to',
    object: { kind: 'value', value: 'penicillin' },
    statement: 'Invented Patient A is allergic to penicillin.',
    confidence: 1,
    validFrom: null,
    validTo: null,
    createdAt: at('2026-01-10'),
    invalidatedAt: null,
    purgedAt: null,
    supersededByFactId: null,
  },
  subject: {
    id: 'e-patient',
    namespace: 'patients:invented',
    type: 'patient',
    name: 'Patient/invented-a',
    createdAt: at('2026-01-10'),
  },
  objectEntity: null,
  sources: [SOURCE],
  archivedAt: null,
  annotations: [
    {
      annotation: {
        id: 'a-1',
        namespace: 'patients:invented',
        factId: 'f-1',
        kind: 'statement_of_disagreement',
        sourceId: 's-a-1',
        createdAt: at('2026-02-01'),
      },
      source: SOURCE,
    },
  ],
  outcome: 'restated',
  supersedes: null,
} satisfies FactWithSources & Pick<RememberedFact, 'outcome' | 'supersedes'>;

describe('toRecordedFactOutput', () => {
  it('gives a restated fact with its annotations, which go wherever the fact goes', () => {
    expect(toRecordedFactOutput(RESTATED).annotations).toEqual([
      {
        annotation_id: 'a-1',
        kind: 'statement_of_disagreement',
        text: 'The patient disagrees.',
        recorded_at: at('2026-02-01'),
      },
    ]);
  });
});
