import type { Change } from '../change-set.ts';
import type { EntityId, FactId, SourceId } from '../fact.ts';
import type { NameMentions } from '../find-names-in-text.ts';
import type { OperationDeps } from '../operation-deps.ts';
import { ok, type Result } from '../result.ts';
import type { ChangeContext } from './operation-inputs.ts';
import { type PlanEntityPurgeInput, planEntityPurge } from './plan-entity-purge.ts';

export type PurgeEntityInput = ChangeContext & PlanEntityPurgeInput;

/**
 * Removes an entity's name and everything about it, in one commit, as ADR 0049 designs it: the
 * entity and every one merged with it; every fact about them, live or not; the sources of those
 * facts and of what explained them; and every other fact from those sources that holds one of the
 * names. A fact from them about something else is kept, as an orphaned fact. Purged text becomes
 * `PURGED_MARKER`. Rows, identifiers, links and audit entries stay. A fact recorded about the
 * entity in the meantime makes the commit `conflict`, and nothing is changed: call it again.
 *
 * What this does not remove is what `purgeContent` does not, and any other text that holds the
 * name, which it returns as `mentions`, for a person to look at.
 */
export async function purgeEntity(
  deps: Pick<OperationDeps, 'store' | 'now' | 'newId' | 'caller'>,
  input: PurgeEntityInput,
): Promise<
  Result<{
    readonly purgedEntityIds: readonly EntityId[];
    readonly purgedFactIds: readonly FactId[];
    readonly purgedSourceIds: readonly SourceId[];
    readonly mentions: NameMentions;
  }>
> {
  const planned = await planEntityPurge(deps, input);
  if (!planned.ok) return planned;
  const { entities, facts, sources, mentions } = planned.value;
  const committed = await deps.store.commit({
    namespace: input.namespace,
    operationId: deps.newId(),
    operation: 'purge',
    trigger: input.trigger,
    callerId: deps.caller?.id ?? null,
    reasonCode: input.reasonCode,
    explainedBySourceId: null,
    occurredAt: deps.now(),
    changes: [
      ...facts.flatMap(({ fact }): Change[] => [
        ...(fact.invalidatedAt === null
          ? [{ kind: 'invalidate_fact', factId: fact.id, supersededByFactId: null } as const]
          : []),
        { kind: 'purge_content', targetKind: 'fact', targetId: fact.id },
      ]),
      ...sources.map(({ id }): Change => ({ kind: 'purge_content', targetKind: 'source', targetId: id })),
      ...entities.map(({ id }): Change => ({ kind: 'purge_content', targetKind: 'entity', targetId: id })),
    ],
  });
  if (!committed.ok) return committed;
  return ok({
    purgedEntityIds: entities.map((entity) => entity.id),
    purgedFactIds: facts.map(({ fact }) => fact.id),
    purgedSourceIds: sources.map((source) => source.id),
    mentions,
  });
}
