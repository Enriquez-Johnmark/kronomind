import { type CalendarDay, calendarDayIn, DEFAULT_TIME_ZONE } from '../calendar-day.ts';
import type { Entity, EntityId, FactId, FactWithSources, Namespace } from '../fact.ts';
import type { OperationDeps } from '../operation-deps.ts';
import { err, ok, type Result } from '../result.ts';
import { toTimestamp } from '../timestamp.ts';
import { readAllEntities } from './read-all-entities.ts';

/** An entity that can be due and is not finished, with everything now true about it. */
export type UnfinishedEntity = {
  readonly entity: Entity;
  /** The last day on which it is on time, or null when no day is known. */
  readonly dueOn: CalendarDay | null;
  /** Whether that day has passed: it is late from the day after. */
  readonly isLate: boolean;
  readonly facts: readonly FactWithSources[];
};

export type UnfinishedEntities = {
  /** The day it is for the owner. */
  readonly today: CalendarDay;
  /** Soonest first, and those with no day last. */
  readonly entities: readonly UnfinishedEntity[];
};

/** How many entities one read of facts asks about. It bounds one query, not the answer. */
const ENTITIES_PER_READ = 200;
/** An unfinished thing must not go missing from the answer, so no fact is cut off. */
const EVERY_FACT = Number.MAX_SAFE_INTEGER;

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
 * is still due. The day is counted in the given time zone, or UTC. For a caller with no access
 * limits only. Reads, and changes nothing.
 */
export async function listUnfinishedEntities(
  deps: Pick<OperationDeps, 'store' | 'domain' | 'now'> & { readonly timeZone?: string },
  input: { readonly namespace: Namespace },
): Promise<Result<UnfinishedEntities>> {
  const { dueList } = deps.domain;
  if (dueList === undefined) {
    return err('invalid_input', `The domain "${deps.domain.name}" has no due list.`);
  }
  const { namespace } = input;
  const knownAt = deps.now();
  const today = calendarDayIn(deps.timeZone ?? DEFAULT_TIME_ZONE, knownAt).day;
  // A change of today is dated 00:00 UTC of today, which east of UTC is still to come in the morning.
  const validAt = toTimestamp(new Date(Math.max(Date.parse(today), Date.parse(knownAt))));
  const read = await readAllEntities(deps.store, namespace);
  if (!read.ok) return read;
  const ids = read.value.filter(({ type }) => type === dueList.entityType).map(({ id }) => id);

  // A store answers with the entity that others were merged into, so merged ones meet here.
  const entities = new Map<EntityId, Entity>();
  const factsOf = new Map<EntityId, Map<FactId, FactWithSources>>();
  for (let start = 0; start < ids.length; start += ENTITIES_PER_READ) {
    const listed = await deps.store.listFacts({
      namespace,
      subjectEntityId: null,
      predicate: null,
      touchingEntityIds: ids.slice(start, start + ENTITIES_PER_READ),
      supersededByFactId: null,
      time: { validAt, knownAt },
      limit: EVERY_FACT,
      access: null,
    });
    if (!listed.ok) return listed;
    for (const found of listed.value) {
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
    const dueOn = readValue(facts, id, dueList.datePredicate);
    unfinished.push({ entity, dueOn, isLate: dueOn !== null && dueOn < today, facts });
  }
  return ok({ today, entities: unfinished.sort(byDueDay) });
}
