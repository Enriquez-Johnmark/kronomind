import type { EntityMergeProposal } from '../entity-merge-proposal.ts';
import type { EntityId } from '../fact.ts';
import type { OperationDeps } from '../operation-deps.ts';
import { err, ok, type Result } from '../result.ts';
import type { ChangeContext } from './operation-inputs.ts';

export type ProposeEntityMergeInput = ChangeContext & {
  readonly fromEntityId: EntityId;
  readonly intoEntityId: EntityId;
};

/**
 * FL-117, ADR 0037. Stores the merge of two entities for a person to decide, in one commit, and
 * merges nothing. Both entities must exist in the namespace.
 */
export async function proposeEntityMerge(
  deps: Pick<OperationDeps, 'store' | 'now' | 'newId' | 'caller'>,
  input: ProposeEntityMergeInput,
): Promise<Result<{ readonly proposalId: string }>> {
  if (input.fromEntityId === input.intoEntityId) {
    return err('invalid_input', 'An entity cannot be merged with itself.');
  }
  const now = deps.now();
  const proposal: EntityMergeProposal = {
    id: deps.newId(),
    namespace: input.namespace,
    fromEntityId: input.fromEntityId,
    intoEntityId: input.intoEntityId,
    reasonCode: input.reasonCode,
    proposedAt: now,
    state: 'pending',
    decidedAt: null,
  };
  const committed = await deps.store.commit({
    namespace: input.namespace,
    operationId: deps.newId(),
    operation: 'proposal',
    trigger: input.trigger,
    callerId: deps.caller?.id ?? null,
    reasonCode: input.reasonCode,
    explainedBySourceId: null,
    occurredAt: now,
    changes: [{ kind: 'record_merge_proposal', proposal }],
  });
  if (!committed.ok) return committed;
  return ok({ proposalId: proposal.id });
}
