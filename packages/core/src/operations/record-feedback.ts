import type { FactId, Source } from '../fact.ts';
import type { FeedbackSignal } from '../feedback.ts';
import type { OperationDeps } from '../operation-deps.ts';
import { readAccessOf } from '../read-access.ts';
import { err, ok, type Result } from '../result.ts';
import { buildSource } from './build-source.ts';
import type { ChangeContext, NewSource } from './operation-inputs.ts';

export type RecordFeedbackInput = ChangeContext & {
  readonly factId: FactId;
  readonly signal: FeedbackSignal;
  /** What was said, kept as a source so it can be purged. */
  readonly source: NewSource | null;
};

/**
 * What was said about a labelled fact carries one of the labels it was read through, so that the
 * comment is as hidden as the fact. About a fact with an open source, it stays as given.
 */
function labelAsFact(source: NewSource, factSources: readonly Pick<Source, 'accessLabel'>[]): NewSource {
  if (factSources.some(({ accessLabel }) => accessLabel === null)) return source;
  const accessLabel = factSources[0]?.accessLabel ?? null;
  return accessLabel === null ? source : { ...source, accessLabel };
}

/**
 * Records that someone found a recalled fact right, wrong or out of date, in one commit with
 * the source that holds what was said. It changes no fact and decides nothing; product 2
 * reads the feedback and acts. The fact may be invalidated: one recalled with a past known-at
 * date can be. For a caller, only a fact it may read takes feedback; another is answered
 * `not_found` (FL-147).
 */
export async function recordFeedback(
  deps: Pick<OperationDeps, 'store' | 'now' | 'newId' | 'caller'>,
  input: RecordFeedbackInput,
): Promise<Result<{ readonly feedbackId: string }>> {
  const { namespace, factId } = input;
  const found = await deps.store.getFact({ namespace, factId, access: readAccessOf(deps.caller) });
  if (!found.ok) return found;
  if (found.value === null) return err('not_found', `No fact ${factId} in this namespace.`);
  const now = deps.now();
  const source =
    input.source === null
      ? null
      : await buildSource(deps, {
          namespace,
          source: labelAsFact(input.source, found.value.sources),
          createdAt: now,
        });
  const feedbackId = deps.newId();
  const committed = await deps.store.commit({
    namespace,
    operationId: deps.newId(),
    operation: 'feedback',
    trigger: input.trigger,
    callerId: deps.caller?.id ?? null,
    reasonCode: input.reasonCode,
    explainedBySourceId: source?.id ?? null,
    occurredAt: now,
    changes: [
      ...(source === null ? [] : [{ kind: 'record_source' as const, source }]),
      {
        kind: 'record_feedback',
        feedback: {
          id: feedbackId,
          namespace,
          factId,
          signal: input.signal,
          trigger: input.trigger,
          sourceId: source?.id ?? null,
          recordedAt: now,
        },
      },
    ],
  });
  if (!committed.ok) return committed;
  return ok({ feedbackId });
}
