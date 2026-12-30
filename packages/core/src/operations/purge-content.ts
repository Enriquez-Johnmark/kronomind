import type { Change } from '../change-set.ts';
import type { FactId, FactWithSources, Namespace, SourceId } from '../fact.ts';
import type { MemoryStore } from '../memory-store.ts';
import type { OperationDeps } from '../operation-deps.ts';
import { err, ok, type Result } from '../result.ts';
import { PurgeReadFailed, readCopies, readExplainingSourceIds, unwrapRead } from './read-for-purge.ts';
import type { ChangeContext } from './operation-inputs.ts';

export type PurgeContentInput = ChangeContext & { readonly sourceId: SourceId };

/** What one purge covers (ADR 0012, "The phase 2 design", questions 1 to 3). */
type PurgeSet = {
  readonly sources: readonly SourceId[];
  readonly facts: readonly FactWithSources[];
  readonly explaining: readonly SourceId[];
};

/**
 * Collects the purge set of a source: it and every source with the same content hash; every
 * fact whose sources are all among them, and every copy of one, a copy being a fact linked by
 * supersession with the same subject, predicate and object; and the sources that explained a
 * change to those facts, or that hold feedback on them.
 */
async function findPurgeSet(
  store: MemoryStore,
  namespace: Namespace,
  target: { readonly id: SourceId; readonly contentHash: string | null },
): Promise<PurgeSet> {
  const sources = new Set<SourceId>([target.id]);
  if (target.contentHash !== null) {
    for (const same of unwrapRead(
      await store.findSourcesByContentHash({ namespace, contentHash: target.contentHash }),
    )) {
      sources.add(same.id);
    }
  }
  const facts = new Map<FactId, FactWithSources>();
  for (const found of unwrapRead(await store.listFactsOfSources({ namespace, sourceIds: [...sources] }))) {
    if (found.sources.every((source) => sources.has(source.id))) facts.set(found.fact.id, found);
  }
  const queue = [...facts.values()];
  for (let next = queue.pop(); next !== undefined; next = queue.pop()) {
    for (const copy of await readCopies(store, { namespace, fact: next.fact })) {
      if (!facts.has(copy.fact.id)) {
        facts.set(copy.fact.id, copy);
        queue.push(copy);
      }
    }
  }
  const explaining = new Set<SourceId>();
  for (const factId of facts.keys()) {
    for (const id of await readExplainingSourceIds(store, { namespace, factId })) explaining.add(id);
  }
  for (const id of sources) explaining.delete(id);
  return { sources: [...sources], facts: [...facts.values()], explaining: [...explaining] };
}

/**
 * Removes the content of a source, in one commit, as ADR 0012 designs it: the source and
 * every source with the same text; every fact that came only from them, and every copy of
 * one; and the content of every source that explained a change to those facts. Purged text
 * becomes `PURGED_MARKER`, a live purged fact is also invalidated, and its keyword and vector
 * entries are removed. Rows, identifiers, links and audit entries stay. Facts that came only
 * from an explaining source are left, as orphaned facts. Purging what is already purged
 * changes nothing and writes no audit entry.
 *
 * What this does not remove (ADR 0012, "What purge does not remove"): freed pages of the
 * database file and its write-ahead log until `clearFreedPages` of `@kronomind/storage` runs,
 * backups and copies of the file, entity names (`purgeEntity` does), and what was sent to the LLM provider.
 */
export async function purgeContent(
  deps: Pick<OperationDeps, 'store' | 'now' | 'newId' | 'caller'>,
  input: PurgeContentInput,
): Promise<
  Result<{ readonly purgedSourceIds: readonly SourceId[]; readonly purgedFactIds: readonly FactId[] }>
> {
  const { namespace } = input;
  let set: PurgeSet;
  const sourceStates = new Map<SourceId, boolean>();
  try {
    const target = unwrapRead(await deps.store.getSource({ namespace, sourceId: input.sourceId }));
    if (target === null) return err('not_found', `No source ${input.sourceId} in this namespace.`);
    set = await findPurgeSet(deps.store, namespace, target);
    for (const sourceId of [...set.sources, ...set.explaining]) {
      const source = unwrapRead(await deps.store.getSource({ namespace, sourceId }));
      sourceStates.set(sourceId, source?.purgedAt !== null);
    }
  } catch (cause) {
    if (cause instanceof PurgeReadFailed) return cause.result;
    throw cause;
  }

  const changes: Change[] = [];
  for (const { fact } of set.facts) {
    if (fact.purgedAt !== null) continue;
    if (fact.invalidatedAt === null) {
      changes.push({ kind: 'invalidate_fact', factId: fact.id, supersededByFactId: null });
    }
    changes.push({ kind: 'purge_content', targetKind: 'fact', targetId: fact.id });
  }
  for (const [sourceId, isPurged] of sourceStates) {
    if (!isPurged) changes.push({ kind: 'purge_content', targetKind: 'source', targetId: sourceId });
  }
  const result = {
    purgedSourceIds: [...sourceStates.keys()],
    purgedFactIds: set.facts.map(({ fact }) => fact.id),
  };
  if (changes.length === 0) return ok(result);

  const committed = await deps.store.commit({
    namespace,
    operationId: deps.newId(),
    operation: 'purge',
    trigger: input.trigger,
    callerId: deps.caller?.id ?? null,
    reasonCode: input.reasonCode,
    explainedBySourceId: null,
    occurredAt: deps.now(),
    changes,
  });
  if (!committed.ok) return committed;
  return ok(result);
}
