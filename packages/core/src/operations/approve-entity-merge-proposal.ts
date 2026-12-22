import type { OperationDeps } from '../operation-deps.ts';
import { singleValuedPredicatesOf } from './single-valued-predicates.ts';
import { ok, type Result } from '../result.ts';
import { type DecideProposalInput, requireDecider } from './decide-proposal-inputs.ts';
import { readPendingMergeProposal, requireReadableMergeEntities } from './read-pending-merge-proposal.ts';

/**
 * FL-117, ADR 0037. A person approves a pending merge proposal: the merge and the decision are
 * one commit, so a merge refused, for example with `conflict`, leaves the proposal pending. The
 * merge can be undone like any other.
 */
export async function approveEntityMergeProposal(
  deps: Pick<OperationDeps, 'store' | 'domain' | 'now' | 'newId' | 'caller'>,
  input: DecideProposalInput,
): Promise<Result<{ readonly mergeId: string }>> {
  const decider = await requireDecider(deps, input);
  if (!decider.ok) return decider;
  const proposal = await readPendingMergeProposal(deps, input);
  if (!proposal.ok) return proposal;
  const readable = await requireReadableMergeEntities(deps, { proposal: proposal.value });
  if (!readable.ok) return readable;
  const now = deps.now();
  const mergeId = deps.newId();
  const committed = await deps.store.commit({
    namespace: input.namespace,
    operationId: deps.newId(),
    operation: 'merge',
    trigger: input.trigger,
    callerId: deps.caller?.id ?? null,
    reasonCode: proposal.value.reasonCode,
    explainedBySourceId: null,
    occurredAt: now,
    changes: [
      {
        kind: 'merge_entities',
        merge: {
          id: mergeId,
          namespace: input.namespace,
          fromEntityId: proposal.value.fromEntityId,
          intoEntityId: proposal.value.intoEntityId,
          mergedAt: now,
          undoneAt: null,
        },
        singleValuedPredicates: singleValuedPredicatesOf(deps.domain),
      },
      { kind: 'decide_merge_proposal', proposalId: input.proposalId, decision: 'approved' },
    ],
  });
  if (!committed.ok) return committed;
  return ok({ mergeId });
}
