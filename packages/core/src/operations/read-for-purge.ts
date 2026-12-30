// What the purge of a source and the purge of an entity both read: the copies of a fact, and the
// sources that explain it (ADR 0012, "The phase 2 design", questions 1 and 2; ADR 0049).
import type { Fact, FactId, FactWithSources, Namespace, SourceId } from '../fact.ts';
import type { MemoryStore } from '../memory-store.ts';
import type { Result } from '../result.ts';

/** A cut-off list would leave facts behind, so the limit is one no memory reaches. */
export const EVERY_FACT = 2_147_483_647;

/** A failed read while a purge set is collected; turned back into its `Result`. */
export class PurgeReadFailed extends Error {
  readonly result: Result<never>;
  constructor(result: Result<never>) {
    super('A read failed while the purge set was collected.');
    this.result = result;
  }
}

/** The value of a read, or a `PurgeReadFailed` that ends the collecting. */
export function unwrapRead<Value>(result: Result<Value>): Value {
  if (!result.ok) throw new PurgeReadFailed(result);
  return result.value;
}

/** Whether two facts state the same thing: the same subject, predicate and object. */
function isCopy(first: Fact, second: Fact): boolean {
  return (
    first.subjectEntityId === second.subjectEntityId &&
    first.predicate === second.predicate &&
    JSON.stringify(first.object) === JSON.stringify(second.object)
  );
}

/** The copies of a fact linked to it by one supersession, in either direction. */
export async function readCopies(
  store: MemoryStore,
  { namespace, fact }: { readonly namespace: Namespace; readonly fact: Fact },
): Promise<FactWithSources[]> {
  const neighbours = [
    ...unwrapRead(
      await store.listFacts({
        namespace,
        subjectEntityId: null,
        predicate: null,
        touchingEntityIds: null,
        supersededByFactId: fact.id,
        time: 'all',
        limit: EVERY_FACT,
        access: null,
      }),
    ),
  ];
  if (fact.supersededByFactId !== null) {
    const next = unwrapRead(
      await store.getFact({ namespace, factId: fact.supersededByFactId, access: null }),
    );
    if (next !== null) neighbours.push(next);
  }
  return neighbours.filter((neighbour) => isCopy(neighbour.fact, fact));
}

/** The sources that explained a change to a fact, hold an annotation of it, or hold feedback on it. */
export async function readExplainingSourceIds(
  store: MemoryStore,
  { namespace, factId }: { readonly namespace: Namespace; readonly factId: FactId },
): Promise<SourceId[]> {
  const entries = unwrapRead(
    await store.listAuditEntries({ namespace, targetKind: 'fact', targetId: factId }),
  );
  const feedback = unwrapRead(await store.listFeedback({ namespace, factId }));
  return [...entries, ...feedback].flatMap(({ sourceId }) => (sourceId === null ? [] : [sourceId]));
}
