import type { Change } from '../change-set.ts';
import type { Entity, EntityId, FactId, FactWithSources, Namespace, Source, SourceId } from '../fact.ts';
import { createNameFinder, type NameMentions } from '../find-names-in-text.ts';
import type { MemoryStore } from '../memory-store.ts';
import type { OperationDeps } from '../operation-deps.ts';
import { err, ok, type Result } from '../result.ts';
import { PurgeReadFailed, readCopies, readExplainingSourceIds, unwrapRead } from './collect-purge-set.ts';
import type { ChangeContext } from './operation-inputs.ts';

export type PlanEntityPurgeInput = {
  readonly namespace: Namespace;
  /** The entity, or one merged with it. */
  readonly entityId: EntityId;
  /** Other names the texts use for it, such as a first name alone. */
  readonly alsoNamed?: readonly string[];
};
export type PurgeEntityInput = ChangeContext & PlanEntityPurgeInput;

/** What the purge of an entity would do. Everything in it is as stored, with its text. */
export type EntityPurgePlan = {
  /** The entity and every one merged with it. */
  readonly entities: readonly Entity[];
  /** The names searched for. */
  readonly names: readonly string[];
  readonly facts: readonly FactWithSources[];
  readonly sources: readonly Source[];
  /** Facts from the purged sources that stay, because they are not about the entity and do not name it. */
  readonly keptFacts: readonly FactWithSources[];
  /** What else holds one of the names, with or without its part in brackets, for a person to judge. It stays. */
  readonly mentions: NameMentions;
};

/** The name without the part in brackets that tells two people of one name apart. */
function withoutBrackets(name: string): string {
  return name.replace(/\s*\([^()]*\)\s*$/u, '');
}

const ENTITY_PAGE_SIZE = 500;
/** A cut-off list would leave facts behind, so the limit is one no memory reaches. */
const EVERY_FACT = 2_147_483_647;

/** The entity and every one merged with it by a merge in force, in either direction. */
async function readMergedEntities(
  store: MemoryStore,
  namespace: Namespace,
  entityId: EntityId,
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
  const found: Entity[] = [];
  let after: EntityId | null = null;
  for (;;) {
    const page: readonly Entity[] = unwrapRead(
      await store.listEntities({ namespace, afterEntityId: after, limit: ENTITY_PAGE_SIZE }),
    );
    found.push(...page.filter((entity) => ids.has(entity.id)));
    const last = page.at(-1);
    if (last === undefined || page.length < ENTITY_PAGE_SIZE) return found;
    after = last.id;
  }
}

/** The facts and sources a purge covers, grown until the rules of ADR 0049, 3 add nothing. */
class PurgeSet {
  readonly facts = new Map<FactId, FactWithSources>();
  readonly sources = new Map<SourceId, Source>();
  /** Every fact of a purged source, purged or not. */
  readonly factsOfSources = new Map<FactId, FactWithSources>();
  readonly #store: MemoryStore;
  readonly #namespace: Namespace;
  readonly #holdsName: (text: string) => boolean;

  constructor(store: MemoryStore, namespace: Namespace, holdsName: (text: string) => boolean) {
    this.#store = store;
    this.#namespace = namespace;
    this.#holdsName = holdsName;
  }

  /** Adds facts, and everything that follows from them. */
  async addFacts(first: readonly FactWithSources[]): Promise<void> {
    const queue = [...first];
    for (let next = queue.pop(); next !== undefined; next = queue.pop()) {
      if (this.facts.has(next.fact.id)) continue;
      this.facts.set(next.fact.id, next);
      queue.push(...(await readCopies(this.#store, this.#namespace, next)));
      const sourceIds = await this.#readSourceIdsOf(next);
      for (const found of await this.#addSources(sourceIds)) {
        if (this.#isNamedIn(found)) queue.push(found);
      }
    }
  }

  #isNamedIn({ fact }: FactWithSources): boolean {
    return (
      this.#holdsName(fact.statement) || (fact.object.kind === 'value' && this.#holdsName(fact.object.value))
    );
  }

  /** The sources of a fact, those that explain it, and those of every proposal to change it. */
  async #readSourceIdsOf({ fact, sources }: FactWithSources): Promise<SourceId[]> {
    const proposals = unwrapRead(
      await this.#store.listProposalsOfFact({ namespace: this.#namespace, factId: fact.id }),
    );
    return [
      ...sources.map((source) => source.id),
      ...(await readExplainingSourceIds(this.#store, this.#namespace, fact.id)),
      ...proposals.map((proposal) => proposal.sourceId),
    ];
  }

  /** Adds sources with every other of the same text, and returns the facts of those that are new. */
  async #addSources(sourceIds: readonly SourceId[]): Promise<readonly FactWithSources[]> {
    const added: SourceId[] = [];
    const add = (source: Source): void => {
      if (this.sources.has(source.id)) return;
      this.sources.set(source.id, source);
      added.push(source.id);
    };
    for (const sourceId of sourceIds) {
      if (this.sources.has(sourceId)) continue;
      const source = unwrapRead(await this.#store.getSource({ namespace: this.#namespace, sourceId }));
      if (source === null) continue;
      add(source);
      if (source.contentHash === null) continue;
      const { contentHash } = source;
      unwrapRead(
        await this.#store.findSourcesByContentHash({ namespace: this.#namespace, contentHash }),
      ).forEach(add);
    }
    if (added.length === 0) return [];
    const facts = unwrapRead(
      await this.#store.listFactsOfSources({ namespace: this.#namespace, sourceIds: added }),
    );
    for (const found of facts) this.factsOfSources.set(found.fact.id, found);
    return facts;
  }
}

async function collectPlan(store: MemoryStore, input: PlanEntityPurgeInput): Promise<EntityPurgePlan | null> {
  const { namespace, entityId, alsoNamed = [] } = input;
  const entities = await readMergedEntities(store, namespace, entityId);
  // A purged entity is not listed, so purging it again finds nothing to purge.
  if (!entities.some((entity) => entity.id === entityId)) return null;
  const names = [...new Set([...entities.map((entity) => entity.name), ...alsoNamed])];
  const set = new PurgeSet(store, namespace, createNameFinder(names));
  await set.addFacts(
    unwrapRead(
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
    ),
  );
  const mentions = unwrapRead(
    await store.findNameMentions({ namespace, names: [...names, ...names.map(withoutBrackets)] }),
  );
  const purgedEntityIds = new Set(entities.map((entity) => entity.id));
  return {
    entities,
    names,
    facts: [...set.facts.values()].filter(({ fact }) => fact.purgedAt === null),
    sources: [...set.sources.values()].filter((source) => source.purgedAt === null),
    keptFacts: [...set.factsOfSources.values()].filter(
      ({ fact }) => fact.purgedAt === null && !set.facts.has(fact.id),
    ),
    mentions: {
      entities: mentions.entities.filter((entity) => !purgedEntityIds.has(entity.id)),
      facts: mentions.facts.filter(({ fact }) => !set.facts.has(fact.id) && !set.factsOfSources.has(fact.id)),
      sources: mentions.sources.filter((source) => !set.sources.has(source.id)),
      proposals: mentions.proposals.filter((proposal) => !set.sources.has(proposal.sourceId)),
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
    const plan = await collectPlan(deps.store, input);
    if (plan === null) return err('not_found', `No entity ${input.entityId} in this namespace.`);
    return ok(plan);
  } catch (cause) {
    if (cause instanceof PurgeReadFailed) return cause.result;
    throw cause;
  }
}

/**
 * Removes an entity's name and everything about it, in one commit, as ADR 0049 designs it: the
 * entity and every one merged with it; every fact about them, live or not; the sources of those
 * facts and of what explained them; and every other fact from those sources that holds one of the
 * names. A fact from them about something else is kept, as an orphaned fact. Purged text becomes
 * `PURGED_MARKER`. Rows, identifiers, links and audit entries stay. A fact recorded about the
 * entity in the meantime makes the commit `conflict`, and nothing is changed: call it again.
 *
 * What this does not remove is what `purgeContent` does not, and any other text that holds the
 * name, which `planEntityPurge` lists.
 */
export async function purgeEntity(
  deps: Pick<OperationDeps, 'store' | 'now' | 'newId' | 'caller'>,
  input: PurgeEntityInput,
): Promise<
  Result<{
    readonly purgedEntityIds: readonly EntityId[];
    readonly purgedFactIds: readonly FactId[];
    readonly purgedSourceIds: readonly SourceId[];
  }>
> {
  const planned = await planEntityPurge(deps, input);
  if (!planned.ok) return planned;
  const { entities, facts, sources } = planned.value;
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
  });
}
