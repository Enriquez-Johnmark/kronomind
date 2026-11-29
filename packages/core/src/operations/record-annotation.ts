import type { Trigger } from '../audit.ts';
import { ANNOTATION_KINDS, type Annotation, type FactId, type Namespace } from '../fact.ts';
import type { OperationDeps } from '../operation-deps.ts';
import { readAccessOf } from '../read-access.ts';
import { err, ok, type Result } from '../result.ts';
import { buildSource } from './build-source.ts';

export type RecordAnnotationInput = {
  readonly namespace: Namespace;
  readonly trigger: Trigger;
  readonly factId: FactId;
  readonly kind: Annotation['kind'];
  /** What the request, denial, statement or rebuttal says, kept as a source so it can be purged. */
  readonly text: string;
};

/**
 * FL-115, ADR 0036. Links an annotation to a fact, in one commit with the source that holds its
 * text, and changes no fact. The kinds come in order on a fact: a denial needs an earlier
 * request, a statement of disagreement an earlier denial, and a rebuttal an earlier statement.
 * For a caller, only a fact it may read can be annotated; another is answered `not_found`.
 */
export async function recordAnnotation(
  deps: Pick<OperationDeps, 'store' | 'now' | 'newId' | 'caller'>,
  input: RecordAnnotationInput,
): Promise<Result<{ readonly annotationId: string }>> {
  const { namespace, factId, kind } = input;
  if (input.text.trim() === '') return err('invalid_input', 'The text of an annotation is empty.');
  const found = await deps.store.getFact({ namespace, factId, access: readAccessOf(deps.caller) });
  if (!found.ok) return found;
  if (found.value === null) return err('not_found', `No fact ${factId} in this namespace.`);
  const earlier = ANNOTATION_KINDS[ANNOTATION_KINDS.indexOf(kind) - 1];
  if (
    earlier !== undefined &&
    !found.value.annotations.some((linked) => linked.annotation.kind === earlier)
  ) {
    return err('invalid_input', `A ${kind} of the fact ${factId} needs an earlier ${earlier} on it.`);
  }

  const now = deps.now();
  // The text has no access label of its own: it is read by whoever reads the fact (ADR 0036).
  const source = await buildSource(deps, {
    namespace,
    source: { kind: 'annotation', locator: null, version: null, content: input.text, observedAt: now },
    createdAt: now,
  });
  const annotation: Annotation = {
    id: deps.newId(),
    namespace,
    factId,
    kind,
    sourceId: source.id,
    createdAt: now,
  };
  const committed = await deps.store.commit({
    namespace,
    operationId: deps.newId(),
    operation: 'annotation',
    trigger: input.trigger,
    callerId: deps.caller?.id ?? null,
    reasonCode: 'annotated',
    explainedBySourceId: source.id,
    occurredAt: now,
    changes: [
      { kind: 'record_source', source },
      { kind: 'record_annotation', annotation },
    ],
  });
  if (!committed.ok) return committed;
  return ok({ annotationId: annotation.id });
}
