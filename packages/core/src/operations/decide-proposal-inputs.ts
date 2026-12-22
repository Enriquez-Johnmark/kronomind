import type { AuditEntry, Trigger } from '../audit.ts';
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

/**
 * Refuses a decision that may not be made, before anything is read about the proposal itself:
 * by anyone but a person, since an agent must not approve its own proposal (FL-043); and, for a
 * caller (ADR 0042, 3), by one that is not an approver, or one whose request recorded the
 * proposal, as its `proposal.recorded` audit entry names it. With no caller, as from the command
 * run by a person on the server, only the first rule applies. A proposal never recorded has no
 * audit entry, so the reading of it that follows answers `not_found`.
 */
export async function requireDecider(
  deps: Pick<OperationDeps, 'store' | 'caller'>,
  input: DecideProposalInput,
): Promise<Result<null>> {
  if (input.trigger !== 'person') {
    return err('invalid_input', `A proposal is decided by a person. The trigger was ${input.trigger}.`);
  }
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
 * Whether the caller may see the proposal (ADR 0042, 8): a pending one when it is in the caller's
 * list of pending proposals, that is, the caller may read its stored fact and its own source; a
 * decided one when the caller may read its stored fact, named in the detail of its
 * `proposal.recorded` audit entry. Otherwise the proposal is answered as one that does not exist.
 */
async function isVisibleToCaller(
  deps: Pick<OperationDeps, 'store' | 'caller'>,
  input: DecideProposalInput & { readonly isPending: boolean; readonly entries: readonly AuditEntry[] },
): Promise<Result<boolean>> {
  const access = readAccessOf(deps.caller);
  if (input.isPending) {
    const visible = await deps.store.listPendingProposals({ namespace: input.namespace, access });
    if (!visible.ok) return visible;
    return ok(visible.value.some((entry) => entry.proposal.id === input.proposalId));
  }
  const recorded = input.entries.find((entry) => entry.action === 'proposal.recorded');
  const storedFactId = recorded?.detail?.storedFactId;
  if (typeof storedFactId !== 'string') return ok(false);
  const stored = await deps.store.getFact({ namespace: input.namespace, factId: storedFactId, access });
  if (!stored.ok) return stored;
  return ok(stored.value !== null);
}

/**
 * Reads a pending proposal. When it is not pending, tells a decided one, which has audit
 * entries, from one that was never recorded in the namespace, which has none. For a caller, a
 * proposal it may not see, pending or decided, is `not_found` too, so that its answer does not
 * tell that a proposal exists over facts it may not read (ADR 0042, 8).
 */
export async function readPendingProposal(
  deps: Pick<OperationDeps, 'store' | 'caller'>,
  input: DecideProposalInput,
): Promise<Result<ProposedChange>> {
  const pending = await deps.store.listPendingProposals({ namespace: input.namespace, access: null });
  if (!pending.ok) return pending;
  const found = pending.value.find((entry) => entry.proposal.id === input.proposalId);
  const entries = await deps.store.listAuditEntries({
    namespace: input.namespace,
    targetKind: 'proposal',
    targetId: input.proposalId,
  });
  if (!entries.ok) return entries;
  const notFound = err('not_found', `No proposal ${input.proposalId} in this namespace.`);
  if (found === undefined && entries.value.length === 0) return notFound;
  if (deps.caller !== null) {
    const visible = await isVisibleToCaller(deps, {
      ...input,
      isPending: found !== undefined,
      entries: entries.value,
    });
    if (!visible.ok) return visible;
    if (!visible.value) return notFound;
  }
  if (found !== undefined) return ok(found.proposal);
  return err('already_exists', `The proposal ${input.proposalId} was already decided.`);
}
