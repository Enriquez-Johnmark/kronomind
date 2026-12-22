import type { Trigger } from '../audit.ts';
import type { Namespace } from '../fact.ts';
import type { OperationDeps } from '../operation-deps.ts';
import type { ProposedChange } from '../proposed-change.ts';
import { readAccessOf } from '../read-access.ts';
import { err, ok, type Result } from '../result.ts';

/** Which proposal to decide, and who decides. Only a person may (FL-043, technical requirement 4). */
export type DecideProposalInput = {
  readonly namespace: Namespace;
  readonly proposalId: string;
  readonly trigger: Trigger;
};

/** Refuses a decision by anyone but a person: an agent must not approve its own proposal. */
export function requirePerson(input: DecideProposalInput): Result<null> {
  if (input.trigger === 'person') return ok(null);
  return err('invalid_input', `A proposal is decided by a person. The trigger was ${input.trigger}.`);
}

/**
 * ADR 0042. Refuses a caller that may not decide the proposal: one that is not an approver, or
 * one whose request recorded the proposal, as its `proposal.recorded` audit entry names it. With
 * no caller, as from the command run by a person on the server, nothing is refused. A proposal
 * never recorded has no audit entry, so the reading of it that follows answers `not_found`.
 */
export async function requireDecidingCaller(
  deps: Pick<OperationDeps, 'store' | 'caller'>,
  input: DecideProposalInput,
): Promise<Result<null>> {
  const { caller } = deps;
  if (caller === null) return ok(null);
  if (!caller.canApprove) {
    return err('forbidden', `The caller ${caller.id} is not an approver, so it cannot decide a proposal.`);
  }
  const entries = await deps.store.listAuditEntries({
    namespace: input.namespace,
    targetKind: 'proposal',
    targetId: input.proposalId,
  });
  if (!entries.ok) return entries;
  const isProposer = entries.value.some(
    (entry) => entry.action === 'proposal.recorded' && entry.callerId === caller.id,
  );
  if (isProposer) {
    return err(
      'forbidden',
      `The proposal ${input.proposalId} was made for the caller ${caller.id}: another approver decides it.`,
    );
  }
  return ok(null);
}

/**
 * Reads a pending proposal. When it is not pending, tells a decided one, which has audit
 * entries, from one that was never recorded in the namespace, which has none. For a caller, a
 * proposal it may not see in the list of pending proposals, because it may not read the stored
 * fact or the proposal's own source, is `not_found` too (ADR 0042, 8).
 */
export async function readPendingProposal(
  deps: Pick<OperationDeps, 'store' | 'caller'>,
  input: DecideProposalInput,
): Promise<Result<ProposedChange>> {
  const pending = await deps.store.listPendingProposals({ namespace: input.namespace, access: null });
  if (!pending.ok) return pending;
  const found = pending.value.find((entry) => entry.proposal.id === input.proposalId);
  if (found !== undefined && deps.caller !== null) {
    const visible = await deps.store.listPendingProposals({
      namespace: input.namespace,
      access: readAccessOf(deps.caller),
    });
    if (!visible.ok) return visible;
    const isVisible = visible.value.some((entry) => entry.proposal.id === input.proposalId);
    if (!isVisible) return err('not_found', `No proposal ${input.proposalId} in this namespace.`);
  }
  if (found !== undefined) return ok(found.proposal);
  const entries = await deps.store.listAuditEntries({
    namespace: input.namespace,
    targetKind: 'proposal',
    targetId: input.proposalId,
  });
  if (!entries.ok) return entries;
  return entries.value.length > 0
    ? err('already_exists', `The proposal ${input.proposalId} was already decided.`)
    : err('not_found', `No proposal ${input.proposalId} in this namespace.`);
}
