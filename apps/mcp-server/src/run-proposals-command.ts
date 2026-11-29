import {
  approveEntityMergeProposal,
  approveProposedChange,
  type EntityMergeProposal,
  type Namespace,
  type OperationDeps,
  ok,
  type ProposedChange,
  rejectEntityMergeProposal,
  rejectProposedChange,
  type Result,
} from '@kronomind/core';
import type { Command } from './read-command.ts';

export type ProposalsCommandDeps = OperationDeps & {
  readonly namespace: Namespace;
  /** Writes one line for the person running the command. */
  readonly write: (line: string) => void;
};

type ProposalsCommand = Extract<
  Command,
  { readonly kind: 'list_proposals' | 'approve_proposal' | 'reject_proposal' }
>;

/** One line per pending proposal: identifier, kind, proposal time, stored fact, and the two statements, `none` when nothing takes its place. */
function describeProposal(proposal: ProposedChange, storedStatement: string): string {
  return [
    proposal.id,
    proposal.supersession.kind,
    proposal.proposedAt,
    proposal.storedFactId,
    storedStatement,
    proposal.newFact?.fact.statement ?? 'none',
  ].join('\t');
}

/** One line per pending merge proposal (FL-117): identifier, `merge`, proposal time, and both entities by identifier and name. */
function describeMergeProposal(proposal: EntityMergeProposal, nameOf: (entityId: string) => string): string {
  return [
    proposal.id,
    'merge',
    proposal.proposedAt,
    proposal.fromEntityId,
    nameOf(proposal.fromEntityId),
    'into',
    proposal.intoEntityId,
    nameOf(proposal.intoEntityId),
  ].join('\t');
}

/** The names of every entity of the namespace, read page by page, so that a person sees whom a merge joins. */
async function readEntityNames(deps: ProposalsCommandDeps): Promise<Result<Map<string, string>>> {
  const names = new Map<string, string>();
  let after: string | null = null;
  for (;;) {
    const page = await deps.store.listEntities({
      namespace: deps.namespace,
      afterEntityId: after,
      limit: 500,
    });
    if (!page.ok) return page;
    for (const entity of page.value) names.set(entity.id, entity.name);
    const last = page.value.at(-1);
    if (last === undefined) return ok(names);
    after = last.id;
  }
}

/**
 * Runs the proposals command of FL-070 and returns the exit code: lists the pending
 * proposals, oldest first, those of a stored fact and then the merge proposals of FL-117, or
 * approves or rejects one of either with the trigger `person`. Only the list
 * prints statements, because a person must see what they approve; no form prints a source's
 * content. It holds no rule about facts: `list` reads, and `approve` or `reject` finds which kind
 * of proposal the identifier names and runs that kind's one operation.
 */
export async function runProposalsCommand(
  deps: ProposalsCommandDeps,
  command: ProposalsCommand,
): Promise<number> {
  const decision = { namespace: deps.namespace, trigger: 'person', proposalId: '' } as const;
  if (command.kind === 'list_proposals') {
    const pending = await deps.store.listPendingProposals({ namespace: deps.namespace, access: null });
    if (!pending.ok) {
      deps.write(`${pending.error.code}: ${pending.error.message}`);
      return 1;
    }
    for (const { proposal, storedFact } of pending.value)
      deps.write(describeProposal(proposal, storedFact.fact.statement));
    const merges = await deps.store.listEntityMergeProposals({ namespace: deps.namespace });
    if (!merges.ok) {
      deps.write(`${merges.error.code}: ${merges.error.message}`);
      return 1;
    }
    const pendingMerges = merges.value.filter((proposal) => proposal.state === 'pending');
    if (pendingMerges.length > 0) {
      const names = await readEntityNames(deps);
      if (!names.ok) {
        deps.write(`${names.error.code}: ${names.error.message}`);
        return 1;
      }
      for (const proposal of pendingMerges)
        deps.write(describeMergeProposal(proposal, (entityId) => names.value.get(entityId) ?? entityId));
    }
    if (pending.value.length === 0 && pendingMerges.length === 0) deps.write('No pending proposals.');
    return 0;
  }
  // A proposal identifier names either a proposal of a stored fact or a merge proposal.
  const merges = await deps.store.listEntityMergeProposals({ namespace: deps.namespace });
  if (!merges.ok) {
    deps.write(`${merges.error.code}: ${merges.error.message}`);
    return 1;
  }
  if (merges.value.some((proposal) => proposal.id === command.proposalId)) {
    const input = { ...decision, proposalId: command.proposalId };
    const decided =
      command.kind === 'approve_proposal'
        ? await approveEntityMergeProposal(deps, input)
        : await rejectEntityMergeProposal(deps, input);
    if (!decided.ok) {
      deps.write(`${decided.error.code}: ${decided.error.message}`);
      return 1;
    }
    deps.write(`${command.kind === 'approve_proposal' ? 'Approved' : 'Rejected'} ${command.proposalId}.`);
    return 0;
  }
  if (command.kind === 'approve_proposal') {
    const approved = await approveProposedChange(deps, { ...decision, proposalId: command.proposalId });
    if (!approved.ok) {
      deps.write(`${approved.error.code}: ${approved.error.message}`);
      return 1;
    }
    deps.write(`Approved ${command.proposalId}.`);
    deps.write(`Changed fact: ${approved.value.changedFactId}`);
    deps.write(`New fact: ${approved.value.newFactId ?? 'none'}`);
    return 0;
  }
  const rejected = await rejectProposedChange(deps, { ...decision, proposalId: command.proposalId });
  if (!rejected.ok) {
    deps.write(`${rejected.error.code}: ${rejected.error.message}`);
    return 1;
  }
  deps.write(`Rejected ${command.proposalId}.`);
  return 0;
}
