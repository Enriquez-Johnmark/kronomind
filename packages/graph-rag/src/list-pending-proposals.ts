import {
  type FactWithSources,
  type Namespace,
  type OperationDeps,
  ok,
  type ProposedChange,
  readAccessOf,
  type Result,
} from '@kronomind/core';
import { recordReadOfCaller } from './record-read-of-caller.ts';

/** A proposal waiting for a person's decision, with the stored fact it would change. */
export type PendingProposal = { readonly proposal: ProposedChange; readonly storedFact: FactWithSources };

/**
 * The pending proposals of a namespace, oldest first, each with the stored fact it would change.
 * For a caller, only those whose stored fact and own source it may read, and the read is
 * recorded with the facts they would change (FL-108, FL-109). Writes nothing else.
 */
export async function listPendingProposals(
  deps: Pick<OperationDeps, 'store' | 'now' | 'newId' | 'caller'>,
  input: { readonly namespace: Namespace },
): Promise<Result<{ readonly proposals: readonly PendingProposal[] }>> {
  const listed = await deps.store.listPendingProposals({
    namespace: input.namespace,
    access: readAccessOf(deps.caller),
  });
  const proposals = listed.ok ? ok({ proposals: listed.value }) : listed;
  return recordReadOfCaller(deps, {
    namespace: input.namespace,
    kind: 'list_proposals',
    result: proposals,
    factIdsOf: (value) => value.proposals.map((pending) => pending.storedFact.fact.id),
  });
}
