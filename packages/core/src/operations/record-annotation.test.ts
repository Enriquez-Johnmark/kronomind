import { describe, expect, it } from 'vitest';
import { createTestCaller } from '../create-test-caller.ts';
import { createTestDeps } from '../create-test-deps.ts';
import type { Annotation } from '../fact.ts';
import type { OperationDeps } from '../operation-deps.ts';
import { recordAnnotation } from './record-annotation.ts';
import { recordFacts } from './record-facts.ts';

const NAMESPACE = 'patients:invented';

/** Records one fact from a note, open unless it carries an access label, and returns its identifier. */
async function recordOne(deps: OperationDeps, accessLabel?: string): Promise<string> {
  const note = {
    kind: 'agent_note',
    locator: null,
    version: null,
    content: 'An invented note.',
    observedAt: deps.now(),
  };
  const recorded = await recordFacts(deps, {
    namespace: NAMESPACE,
    trigger: 'person',
    reasonCode: 'stated',
    source: accessLabel === undefined ? note : { ...note, accessLabel },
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
  const [factId] = recorded.value.factIds;
  if (factId === undefined) throw new Error('No fact was recorded.');
  return factId;
}

const annotate = (deps: OperationDeps, factId: string, kind: Annotation['kind'], text = `A ${kind}.`) =>
  recordAnnotation(deps, { namespace: NAMESPACE, trigger: 'person', factId, kind, text });

describe('recordAnnotation', () => {
  it('records a request, its denial, a statement of disagreement and a rebuttal, in that order, each with its text', async () => {
    const deps = createTestDeps({ now: '2026-06-01' });
    const factId = await recordOne(deps);

    const results = [
      await annotate(deps, factId, 'amendment_request', 'The allergy is wrong.'),
      await annotate(deps, factId, 'amendment_denial', 'The record is correct.'),
      await annotate(deps, factId, 'statement_of_disagreement', 'I have never reacted to penicillin.'),
      await annotate(deps, factId, 'rebuttal', 'A reaction was documented in 2020.'),
    ];
    const found = await deps.store.getFact({ namespace: NAMESPACE, factId, access: null });

    expect(results.map((result) => result.ok)).toEqual([true, true, true, true]);
    expect(
      found.ok && found.value?.annotations.map((linked) => [linked.annotation.kind, linked.source.content]),
    ).toEqual([
      ['amendment_request', 'The allergy is wrong.'],
      ['amendment_denial', 'The record is correct.'],
      ['statement_of_disagreement', 'I have never reacted to penicillin.'],
      ['rebuttal', 'A reaction was documented in 2020.'],
    ]);
  });

  it('refuses a denial with no request, a statement with no denial, and a rebuttal with no statement', async () => {
    const deps = createTestDeps({ now: '2026-06-01' });
    const factId = await recordOne(deps);

    const denial = await annotate(deps, factId, 'amendment_denial');
    const statement = await annotate(deps, factId, 'statement_of_disagreement');
    const rebuttal = await annotate(deps, factId, 'rebuttal');

    expect([denial, statement, rebuttal].map((result) => (result.ok ? null : result.error.code))).toEqual([
      'invalid_input',
      'invalid_input',
      'invalid_input',
    ]);
  });

  it('refuses an annotation with an empty text', async () => {
    const deps = createTestDeps({ now: '2026-06-01' });
    const factId = await recordOne(deps);

    const empty = await annotate(deps, factId, 'amendment_request', '  ');

    expect(empty.ok ? null : empty.error.code).toBe('invalid_input');
  });

  it('answers not_found for a fact that is not in the namespace', async () => {
    const deps = createTestDeps({ now: '2026-06-01' });

    const unknown = await annotate(deps, 'f-unknown', 'amendment_request');

    expect(unknown.ok ? null : unknown.error.code).toBe('not_found');
  });

  it('lets a caller annotate only a fact it may read, and answers not_found for one it may not', async () => {
    const deps = createTestDeps({ now: '2026-06-01' });
    const hidden = await recordOne(deps, 'ward:a');
    const caller = await createTestCaller(deps.store, { namespace: NAMESPACE, accessLabels: ['ward:b'] });
    const allowed = await createTestCaller(deps.store, { namespace: NAMESPACE, accessLabels: ['ward:a'] });

    const refused = await annotate({ ...deps, caller }, hidden, 'amendment_request');
    const accepted = await annotate({ ...deps, caller: allowed }, hidden, 'amendment_request');

    expect(refused.ok ? null : refused.error.code).toBe('not_found');
    expect(accepted.ok).toBe(true);
  });
});
