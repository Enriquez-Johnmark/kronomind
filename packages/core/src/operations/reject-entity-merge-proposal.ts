import type { OperationDeps } from '../operation-deps.ts';
import { ok, type Result } from '../result.ts';
import { type DecideProposalInput, requireDecidingCaller, requirePerson } from './decide-proposal-inputs.ts';
import { readPendingMergeProposal } from './read-pending-merge-proposal.ts';

/** FL-117, ADR 0037. A person rejects a pending merge proposal, in one commit, and nothing is merged. */
export async function rejectEntityMergeProposal(
  deps: Pick<OperationDeps, 'store' | 'now' | 'newId' | 'caller'>,
  input: DecideProposalInput,
): Promise<Result<{ readonly proposalId: string }>> {
  const person = requirePerson(input);
  if (!person.ok) return person;
  const decider = await requireDecidingCaller(deps, input);
  if (!decider.ok) return decider;
  const proposal = await readPendingMergeProposal(deps, input);
  if (!proposal.ok) return proposal;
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
