import type { CalendarDay } from '../calendar-day.ts';
import type { Domain } from '../domain.ts';
import type { Entity, EntityId, FactId, FactWithSources, Namespace } from '../fact.ts';
import type { MemoryStore } from '../memory-store.ts';
import { err, ok, type Result } from '../result.ts';
import type { Timestamp } from '../timestamp.ts';

/** An entity that can be due and is not finished, with everything now true about it. */
export type UnfinishedEntity = {
  readonly entity: Entity;
  /** The last day on which it is on time, or null when no day is known. */
  readonly dueOn: CalendarDay | null;
  readonly facts: readonly FactWithSources[];
};

const ENTITY_PAGE_SIZE = 500;
/** How many entities one read of facts asks about. It bounds one query, not the answer. */
const ENTITIES_PER_READ = 200;
/** An unfinished thing must not go missing from the answer, so no fact is cut off. */
const EVERY_FACT = Number.MAX_SAFE_INTEGER;

async function readEntityIds(
  store: MemoryStore,
  input: { readonly namespace: Namespace; readonly type: string },
): Promise<Result<readonly EntityId[]>> {
  const ids: EntityId[] = [];
  let after: EntityId | null = null;
  for (;;) {
    const page = await store.listEntities({
      namespace: input.namespace,
      afterEntityId: after,
      limit: ENTITY_PAGE_SIZE,
    });
    if (!page.ok) return page;
    ids.push(...page.value.filter((entity) => entity.type === input.type).map((entity) => entity.id));
    const last = page.value.at(-1);
    if (last === undefined || page.value.length < ENTITY_PAGE_SIZE) return ok(ids);
    after = last.id;
  }
}

const readValue = (
  facts: readonly FactWithSources[],
  entityId: EntityId,
  predicate: string,
): string | null => {
  for (const { fact, subject } of facts) {
    if (subject.id === entityId && fact.predicate === predicate && fact.object.kind === 'value') {
      return fact.object.value;
    }
  }
  return null;
};

/** By day, soonest first and those with none last; then by name and identifier, so that the order never varies. */
function byDueDay(a: UnfinishedEntity, b: UnfinishedEntity): number {
  const keyOf = ({ dueOn, entity }: UnfinishedEntity) => [dueOn ?? '~', entity.name, entity.id] as const;
  const [first, second] = [keyOf(a), keyOf(b)];
  for (const [index, part] of first.entries()) {
    const other = second[index] ?? '';
    if (part !== other) return part < other ? -1 : 1;
  }
  return 0;
}

/**
 * FL-159, ADR 0051. Every entity of the type the domain's due list names that is not in a finished
 * state, soonest first. An entity with no state is unfinished; one that no current fact is about is
 * left out, since nothing is known of it any more. Archived facts count: a thing nobody asked about
 * is still due. For a caller with no access limits only. Reads, and changes nothing.
 */
export async function listUnfinishedEntities(
  deps: { readonly store: MemoryStore; readonly domain: Domain },
  input: { readonly namespace: Namespace; readonly at: Timestamp },
): Promise<Result<readonly UnfinishedEntity[]>> {
  const { dueList } = deps.domain;
  if (dueList === undefined) {
    return err('invalid_input', `The domain "${deps.domain.name}" has no due list.`);
  }
  const { namespace, at } = input;
  const ids = await readEntityIds(deps.store, { namespace, type: dueList.entityType });
  if (!ids.ok) return ids;

  // A store answers with the entity that others were merged into, so merged ones meet here.
  const entities = new Map<EntityId, Entity>();
  const factsOf = new Map<EntityId, Map<FactId, FactWithSources>>();
  for (let start = 0; start < ids.value.length; start += ENTITIES_PER_READ) {
    const read = await deps.store.listFacts({
      namespace,
      subjectEntityId: null,
      predicate: null,
      touchingEntityIds: ids.value.slice(start, start + ENTITIES_PER_READ),
      supersededByFactId: null,
      time: { validAt: at, knownAt: at },
      limit: EVERY_FACT,
      access: null,
    });
    if (!read.ok) return read;
    for (const found of read.value) {
      for (const entity of [found.subject, found.objectEntity]) {
        if (entity === null || entity.type !== dueList.entityType) continue;
        entities.set(entity.id, entity);
        const facts = factsOf.get(entity.id) ?? new Map<FactId, FactWithSources>();
        factsOf.set(entity.id, facts.set(found.fact.id, found));
      }
    }
  }

  const unfinished: UnfinishedEntity[] = [];
  for (const [id, entity] of entities) {
    const facts = [...(factsOf.get(id)?.values() ?? [])];
    const state = readValue(facts, id, dueList.statePredicate);
    if (state !== null && dueList.finishedStates.includes(state)) continue;
    unfinished.push({ entity, dueOn: readValue(facts, id, dueList.datePredicate), facts });
  }
  return ok(unfinished.sort(byDueDay));
}
