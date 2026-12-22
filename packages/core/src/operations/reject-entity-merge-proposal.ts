import type { OperationDeps } from '../operation-deps.ts';
import { ok, type Result } from '../result.ts';
import { type DecideProposalInput, requireDecider } from './decide-proposal-inputs.ts';
import { readPendingMergeProposal, requireReadableMergeEntities } from './read-pending-merge-proposal.ts';

/** FL-117, ADR 0037. A person rejects a pending merge proposal, in one commit, and nothing is merged. */
export async function rejectEntityMergeProposal(
  deps: Pick<OperationDeps, 'store' | 'now' | 'newId' | 'caller'>,
  input: DecideProposalInput,
): Promise<Result<{ readonly proposalId: string }>> {
  const decider = await requireDecider(deps, input);
  if (!decider.ok) return decider;
  const proposal = await readPendingMergeProposal(deps, input);
  if (!proposal.ok) return proposal;
  const readable = await requireReadableMergeEntities(deps, { proposal: proposal.value });
  if (!readable.ok) return readable;
  const committed = await deps.store.commit({
    namespace: input.namespace,
    operationId: deps.newId(),
    operation: 'proposal',
    trigger: input.trigger,
    callerId: deps.caller?.id ?? null,
    reasonCode: 'requested',
    explainedBySourceId: null,
    occurredAt: deps.now(),
    changes: [{ kind: 'decide_merge_proposal', proposalId: input.proposalId, decision: 'rejected' }],
  });
  if (!committed.ok) return committed;
  return ok({ proposalId: input.proposalId });
}
