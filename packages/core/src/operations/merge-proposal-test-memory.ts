// Shared by the tests of the three merge proposal operations (FL-117): one memory with two
// entities for one invented patient, each with one fact, and a proposal to merge them. Imports
// no test framework, as the other helpers of core do.
import { createTestDeps } from '../create-test-deps.ts';
import type { OperationDeps } from '../operation-deps.ts';
import type { Result } from '../result.ts';
import { proposeEntityMerge } from './propose-entity-merge.ts';
import { recordFacts } from './record-facts.ts';

export const MERGE_NAMESPACE = 'patients:invented';

/** A memory with two entities of one invented patient, and the dependencies to change it. */
export async function createTwoPatientMemory(): Promise<OperationDeps> {
  const deps = createTestDeps({ now: '2026-06-01' });
  for (const [id, name, value] of [
    ['e-patient-a', 'Invented Patient A', 'penicillin'],
    ['e-patient-a2', 'Invented Patient A.', 'latex'],
  ] as const) {
    const recorded = await recordFacts(deps, {
      namespace: MERGE_NAMESPACE,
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
            subjectEntityId: id,
            predicate: 'depends_on',
            object: { kind: 'value', value },
            statement: `Invented Patient A is allergic to ${value}.`,
            confidence: 1,
            validFrom: null,
            validTo: null,
          },
          newEntities: [{ id, type: 'repository', name }],
        },
      ],
      restatedFactIds: [],
    });
    if (!recorded.ok) throw new Error(recorded.error.message);
  }
  return deps;
}

/** Proposes, as the duplicate job does, to merge the second entity into the first. */
export function proposeTheMerge(deps: OperationDeps): Promise<Result<{ readonly proposalId: string }>> {
  return proposeEntityMerge(deps, {
    namespace: MERGE_NAMESPACE,
    trigger: 'maintenance',
    reasonCode: 'same_entity',
    fromEntityId: 'e-patient-a2',
    intoEntityId: 'e-patient-a',
  });
}

/** Proposes the merge and returns the proposal's identifier, failing the test on an error. */
export async function proposedMergeId(deps: OperationDeps): Promise<string> {
  const proposed = await proposeTheMerge(deps);
  if (!proposed.ok) throw new Error(proposed.error.message);
  return proposed.value.proposalId;
}
