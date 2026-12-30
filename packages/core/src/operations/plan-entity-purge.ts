import type { Entity, EntityId, FactId, FactWithSources, Namespace, Source, SourceId } from '../fact.ts';
import { createNameFinder, type NameMentions } from '../find-names-in-text.ts';
import type { MemoryStore } from '../memory-store.ts';
import type { OperationDeps } from '../operation-deps.ts';
import { err, ok, type Result } from '../result.ts';
import { readAllEntities } from './read-all-entities.ts';
import {
  EVERY_FACT,
  PurgeReadFailed,
  readCopies,
  readExplainingSourceIds,
  unwrapRead,
} from './read-for-purge.ts';

export type PlanEntityPurgeInput = {
  readonly namespace: Namespace;
  /** The entity, or one merged with it. */
  readonly entityId: EntityId;
  /** Other names the texts use for it, such as a first name alone. */
  readonly alsoNamed?: readonly string[];
};

/** What the purge of an entity would do. Everything in it is as stored, with its text. */
export type EntityPurgePlan = {
  /** The entity and every one merged with it. */
  readonly entities: readonly Entity[];
  /** The names searched for. */
  readonly names: readonly string[];
  readonly facts: readonly FactWithSources[];
  readonly sources: readonly Source[];
  /** Facts from the purged sources that stay, because they are not about the entity and hold none of its names. */
  readonly keptFacts: readonly FactWithSources[];
  /**
   * What stays and holds one of the names, with or without its part in brackets, for a person to
   * judge. A kept fact that holds one only without that part is here too.
   */
  readonly mentions: NameMentions;
};

/** The name without the part in brackets that tells two people of one name apart. */
function withoutBrackets(name: string): string {
  return name.replace(/\s*\([^()]*\)\s*$/u, '');
}

/** The entity and every one merged with it by a merge in force, in either direction. */
async function readMergedEntities(
  store: MemoryStore,
  { namespace, entityId }: PlanEntityPurgeInput,
): Promise<Entity[]> {
  const ids = new Set([entityId]);
  const merges = unwrapRead(await store.listEntityMerges({ namespace })).filter(
    (merge) => merge.undoneAt === null,
  );
  for (let size = 0; size !== ids.size; ) {
    size = ids.size;
    for (const { fromEntityId, intoEntityId } of merges) {
      if (ids.has(fromEntityId)) ids.add(intoEntityId);
      if (ids.has(intoEntityId)) ids.add(fromEntityId);
    }
  }
  return unwrapRead(await readAllEntities(store, namespace)).filter((entity) => ids.has(entity.id));
}

/** The sources of a fact, those that explain it, and those of every proposal to change it. */
async function readSourceIdsOf(
  store: MemoryStore,
  namespace: Namespace,
  { fact, sources }: FactWithSources,
): Promise<SourceId[]> {
  const proposals = unwrapRead(await store.listProposalsOfFact({ namespace, factId: fact.id }));
  return [
    ...sources.map((source) => source.id),
    ...(await readExplainingSourceIds(store, { namespace, factId: fact.id })),
    ...proposals.map((proposal) => proposal.sourceId),
  ];
}

/** A source with every other of the same text. */
async function readSameSources(
  store: MemoryStore,
  namespace: Namespace,
  sourceId: SourceId,
): Promise<readonly Source[]> {
  const source = unwrapRead(await store.getSource({ namespace, sourceId }));
  if (source === null) return [];
  const { contentHash } = source;
  if (contentHash === null) return [source];
  return [source, ...unwrapRead(await store.findSourcesByContentHash({ namespace, contentHash }))];
}

/**
 * The facts and sources a purge covers, grown from the facts about the entity until the rules of
 * ADR 0049, 3 add nothing, with every fact of a purged source, purged or not.
 */
async function collectPurgeSet(
  store: MemoryStore,
  input: {
    readonly namespace: Namespace;
    readonly factsAboutEntity: readonly FactWithSources[];
    readonly holdsName: (text: string) => boolean;
  },
) {
  const { namespace, holdsName } = input;
  const facts = new Map<FactId, FactWithSources>();
  const sources = new Map<SourceId, Source>();
  const factsOfSources = new Map<FactId, FactWithSources>();
  const queue = [...input.factsAboutEntity];
  for (let next = queue.pop(); next !== undefined; next = queue.pop()) {
    if (facts.has(next.fact.id)) continue;
    facts.set(next.fact.id, next);
    queue.push(...(await readCopies(store, { namespace, fact: next.fact })));

    const added: SourceId[] = [];
    for (const sourceId of await readSourceIdsOf(store, namespace, next)) {
      if (sources.has(sourceId)) continue;
      for (const source of await readSameSources(store, namespace, sourceId)) {
        if (sources.has(source.id)) continue;
        sources.set(source.id, source);
        added.push(source.id);
      }
    }
    if (added.length === 0) continue;
    for (const found of unwrapRead(await store.listFactsOfSources({ namespace, sourceIds: added }))) {
      factsOfSources.set(found.fact.id, found);
      const { statement, object } = found.fact;
      if (holdsName(statement) || (object.kind === 'value' && holdsName(object.value))) queue.push(found);
    }
  }
  return { facts, sources, factsOfSources };
}

async function buildPlan(store: MemoryStore, input: PlanEntityPurgeInput): Promise<EntityPurgePlan | null> {
  const { namespace, entityId, alsoNamed = [] } = input;
  const entities = await readMergedEntities(store, input);
  // A purged entity is not listed, so purging it again finds nothing to purge.
  if (!entities.some((entity) => entity.id === entityId)) return null;
  const names = [...new Set([...entities.map((entity) => entity.name), ...alsoNamed])];
  const factsAboutEntity = unwrapRead(
    await store.listFacts({
      namespace,
      subjectEntityId: null,
      predicate: null,
      touchingEntityIds: entities.map((entity) => entity.id),
      supersededByFactId: null,
      time: 'all',
      limit: EVERY_FACT,
      access: null,
    }),
  );
  const { facts, sources, factsOfSources } = await collectPurgeSet(store, {
    namespace,
    factsAboutEntity,
    holdsName: createNameFinder(names),
  });
  const mentions = unwrapRead(
    await store.findNameMentions({ namespace, names: [...names, ...names.map(withoutBrackets)] }),
  );
  const purgedEntityIds = new Set(entities.map((entity) => entity.id));
  return {
    entities,
    names,
    facts: [...facts.values()].filter(({ fact }) => fact.purgedAt === null),
    sources: [...sources.values()].filter((source) => source.purgedAt === null),
    keptFacts: [...factsOfSources.values()].filter(
      ({ fact }) => fact.purgedAt === null && !facts.has(fact.id),
    ),
    mentions: {
      entities: mentions.entities.filter((entity) => !purgedEntityIds.has(entity.id)),
      facts: mentions.facts.filter(({ fact }) => !facts.has(fact.id)),
      sources: mentions.sources.filter((source) => !sources.has(source.id)),
      proposals: mentions.proposals.filter((proposal) => !sources.has(proposal.sourceId)),
    },
  };
}

/**
 * Works out what `purgeEntity` would do, and changes nothing (FL-154, ADR 0049). `not_found` when
 * the namespace has no such entity, or it is already purged.
 */
export async function planEntityPurge(
  deps: Pick<OperationDeps, 'store'>,
  input: PlanEntityPurgeInput,
): Promise<Result<EntityPurgePlan>> {
  try {
    const plan = await buildPlan(deps.store, input);
    if (plan === null) return err('not_found', `No entity ${input.entityId} in this namespace.`);
    return ok(plan);
  } catch (cause) {
    if (cause instanceof PurgeReadFailed) return cause.result;
    throw cause;
  }
}
