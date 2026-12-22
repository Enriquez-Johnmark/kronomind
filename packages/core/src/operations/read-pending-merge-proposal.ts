import type { EntityMergeProposal } from '../entity-merge-proposal.ts';
import type { OperationDeps } from '../operation-deps.ts';
import { canReadFact, readAccessOf } from '../read-access.ts';
import { err, ok, type Result } from '../result.ts';
import type { DecideProposalInput } from './decide-proposal-inputs.ts';

// More facts than this on two entities are not checked one by one; the decision is refused.
const MOST_FACTS_CHECKED = 10_000;

/** Reads a pending merge proposal: `not_found` for one never made, `already_exists` for one decided. */
export async function readPendingMergeProposal(
  deps: Pick<OperationDeps, 'store' | 'caller'>,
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

/**
 * ADR 0037, ADR 0042, 8. Refuses with `forbidden` a caller that may not read every fact of the two
 * entities of a merge proposal, invalidated ones included, since a merge reaches all of them. More
 * facts than are checked one by one are refused too. With no caller, nothing is refused.
 */
export async function requireReadableMergeEntities(
  deps: Pick<OperationDeps, 'store' | 'caller'>,
  input: { readonly proposal: EntityMergeProposal },
): Promise<Result<null>> {
  const { proposal } = input;
  if (deps.caller === null) return ok(null);
  const facts = await deps.store.listFacts({
    namespace: proposal.namespace,
    subjectEntityId: null,
    predicate: null,
    touchingEntityIds: [proposal.fromEntityId, proposal.intoEntityId],
    supersededByFactId: null,
    time: 'all',
    limit: MOST_FACTS_CHECKED + 1,
    access: null,
  });
  if (!facts.ok) return facts;
  const access = readAccessOf(deps.caller);
  const isAllReadable =
    facts.value.length <= MOST_FACTS_CHECKED &&
    facts.value.every((entry) => canReadFact(entry.sources, access));
  if (!isAllReadable) {
    return err(
      'forbidden',
      `The caller ${deps.caller.id} may not read every fact of the two entities, so it cannot decide this merge.`,
    );
  }
  return ok(null);
}
