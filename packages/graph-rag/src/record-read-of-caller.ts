import type { FactId, Namespace, OperationDeps, ReadKind, Result } from '@kronomind/core';

/**
 * ADR 0032 (FL-109): records the read a use case just made for its caller, with the facts it
 * returned or the code of its error, and returns what the read returned. A read for no caller
 * records nothing. When the record cannot be written the read fails with that error, so that
 * no caller is answered by a read the log does not hold.
 */
export async function recordReadOfCaller<T>(
  deps: Pick<OperationDeps, 'store' | 'now' | 'newId' | 'caller'>,
  read: {
    readonly namespace: Namespace;
    readonly kind: Exclude<ReadKind, 'refused'>;
    /** What the read returned, to record and then to answer with. */
    readonly result: Result<T>;
    /** The facts a successful read returned. */
    readonly factIdsOf: (value: T) => readonly FactId[];
  },
): Promise<Result<T>> {
  const { result, factIdsOf } = read;
  if (deps.caller === null) return result;
  const recorded = await deps.store.recordRead({
    id: deps.newId(),
    namespace: read.namespace,
    callerId: deps.caller.id,
    readAt: deps.now(),
    kind: read.kind,
    outcome: result.ok ? 'ok' : result.error.code,
    factIds: result.ok ? factIdsOf(result.value) : [],
  });
  return recorded.ok ? result : recorded;
}
