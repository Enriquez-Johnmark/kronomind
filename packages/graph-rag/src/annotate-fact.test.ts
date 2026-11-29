// The annotation use case of FL-116, on an in-memory store. Every record here is invented.
import { createTestDeps, type OperationDeps, recordFacts } from '@kronomind/core';
import { describe, expect, it } from 'vitest';
import { annotateFact } from './annotate-fact.ts';

const NAMESPACE = 'patients:invented';

async function recordOne(deps: OperationDeps): Promise<string> {
  const recorded = await recordFacts(deps, {
    namespace: NAMESPACE,
    trigger: 'person',
    reasonCode: 'stated',
    source: {
      kind: 'agent_note',
      locator: null,
      version: null,
      content: 'An invented note.',
      observedAt: deps.now(),
    },
    drafts: [
      {
        fact: {
          subjectEntityId: 'e-patient',
          predicate: 'depends_on',
          object: { kind: 'value', value: 'penicillin' },
          statement: 'Invented Patient A is allergic to penicillin.',
          confidence: 1,
          validFrom: null,
          validTo: null,
        },
        newEntities: [{ id: 'e-patient', type: 'repository', name: 'Invented Patient A' }],
      },
    ],
    restatedFactIds: [],
  });
  if (!recorded.ok) throw new Error(recorded.error.message);
  return recorded.value.factIds[0] ?? '';
}

describe('annotateFact', () => {
  it('records an annotation on a fact and returns its identifier', async () => {
    const deps = createTestDeps({ now: '2026-06-01' });
    const factId = await recordOne(deps);

    const annotated = await annotateFact(deps, {
      namespace: NAMESPACE,
      trigger: 'person',
      factId,
      kind: 'amendment_request',
      text: 'The allergy is wrong.',
    });
    const found = await deps.store.getFact({ namespace: NAMESPACE, factId, access: null });

    expect(
      annotated.ok && found.ok && found.value?.annotations.map((linked) => linked.annotation.id),
    ).toEqual([annotated.ok ? annotated.value.annotationId : null]);
  });

  it('refuses a text that holds a secret, and records nothing', async () => {
    const deps = createTestDeps({ now: '2026-06-01' });
    const factId = await recordOne(deps);

    const refused = await annotateFact(deps, {
      namespace: NAMESPACE,
      trigger: 'person',
      factId,
      kind: 'amendment_request',
      text: `My token is kmt_${'Q'.repeat(43)}.`,
    });
    const found = await deps.store.getFact({ namespace: NAMESPACE, factId, access: null });

    expect(refused.ok ? null : refused.error.code).toBe('invalid_input');
    expect(found.ok && found.value?.annotations).toEqual([]);
  });
});
