import {
  type Entity,
  type EntityMergeProposal,
  type Namespace,
  type OperationDeps,
  ok,
  readAllEntities,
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
  const read = await readAllEntities(deps.store, namespace);
  if (!read.ok) return read;
  const entities = new Map(read.value.map((entity) => [entity.id, entity]));
  const proposals: PendingMergeProposal[] = [];
  for (const proposal of pending) {
    const fromEntity = entities.get(proposal.fromEntityId);
    const intoEntity = entities.get(proposal.intoEntityId);
    // A store requires both entities to exist when the proposal is recorded, and never deletes one.
    if (fromEntity !== undefined && intoEntity !== undefined)
      proposals.push({ proposal, fromEntity, intoEntity });
  }
  return ok({ proposals });
}
