import {
  type Entity,
  type EntityMergeProposal,
  type Namespace,
  type OperationDeps,
  ok,
  type Result,
} from '@kronomind/core';
import { recordReadOfCaller } from './record-read-of-caller.ts';

/** A merge proposal waiting for a person's decision, with the two entities it would join. */
export type PendingMergeProposal = {
  readonly proposal: EntityMergeProposal;
  /** The entity that would be merged into the other. */
  readonly fromEntity: Entity;
  readonly intoEntity: Entity;
};

// Entities are read in pages of this size to find the two of each proposal.
const ENTITY_PAGE_SIZE = 500;

/** Every entity of the namespace by identifier, read page by page, merged ones included. */
async function readEntitiesById(
  deps: Pick<OperationDeps, 'store'>,
  namespace: Namespace,
): Promise<Result<ReadonlyMap<string, Entity>>> {
  const entities = new Map<string, Entity>();
  let after: string | null = null;
  for (;;) {
    const page = await deps.store.listEntities({ namespace, afterEntityId: after, limit: ENTITY_PAGE_SIZE });
    if (!page.ok) return page;
    for (const entity of page.value) entities.set(entity.id, entity);
    const last = page.value.at(-1);
    if (last === undefined || page.value.length < ENTITY_PAGE_SIZE) return ok(entities);
    after = last.id;
  }
}

/**
 * FL-137, ADR 0042. The pending merge proposals of a namespace, oldest first, each with the two
 * entities it would join, so that a person sees whom a merge joins. Entity names are not limited
 * by access labels (ADR 0031), so every caller of the namespace sees every one; the list is
 * recorded as a read of the caller, naming no fact. Writes nothing else.
 */
export async function listPendingMergeProposals(
  deps: Pick<OperationDeps, 'store' | 'now' | 'newId' | 'caller'>,
  input: { readonly namespace: Namespace },
): Promise<Result<{ readonly proposals: readonly PendingMergeProposal[] }>> {
  return recordReadOfCaller(deps, {
    namespace: input.namespace,
    kind: 'list_proposals',
    result: await readPendingMergeProposals(deps, input.namespace),
    factIdsOf: () => [],
  });
}

async function readPendingMergeProposals(
  deps: Pick<OperationDeps, 'store'>,
  namespace: Namespace,
): Promise<Result<{ readonly proposals: readonly PendingMergeProposal[] }>> {
  const listed = await deps.store.listEntityMergeProposals({ namespace });
  if (!listed.ok) return listed;
  const pending = listed.value.filter((proposal) => proposal.state === 'pending');
  if (pending.length === 0) return ok({ proposals: [] });
  const entities = await readEntitiesById(deps, namespace);
  if (!entities.ok) return entities;
  const proposals: PendingMergeProposal[] = [];
  for (const proposal of pending) {
    const fromEntity = entities.value.get(proposal.fromEntityId);
    const intoEntity = entities.value.get(proposal.intoEntityId);
    // A store requires both entities to exist when the proposal is recorded, and never deletes one.
    if (fromEntity !== undefined && intoEntity !== undefined)
      proposals.push({ proposal, fromEntity, intoEntity });
  }
  return ok({ proposals });
}
