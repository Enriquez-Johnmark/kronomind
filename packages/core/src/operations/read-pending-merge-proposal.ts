import type { EntityMergeProposal } from '../entity-merge-proposal.ts';
import type { OperationDeps } from '../operation-deps.ts';
import { err, ok, type Result } from '../result.ts';
import type { DecideProposalInput } from './decide-proposal-inputs.ts';

/** Reads a pending merge proposal: `not_found` for one never made, `already_exists` for one decided. */
export async function readPendingMergeProposal(
  deps: Pick<OperationDeps, 'store'>,
  input: DecideProposalInput,
): Promise<Result<EntityMergeProposal>> {
  const listed = await deps.store.listEntityMergeProposals({ namespace: input.namespace });
  if (!listed.ok) return listed;
  const found = listed.value.find((proposal) => proposal.id === input.proposalId);
  if (found === undefined)
    return err('not_found', `No merge proposal ${input.proposalId} in this namespace.`);
  if (found.state !== 'pending') {
    return err('already_exists', `The merge proposal ${input.proposalId} was already ${found.state}.`);
  }
  return ok(found);
}
