// FL-136, ADR 0042: the four decision operations, for a caller. Only an approver decides, and never
// a proposal its own request made; with no caller, as from the command, a person decides as before.
// Every caller and patient here is invented.
import { describe, expect, it } from 'vitest';
import type { Caller } from '../caller.ts';
import type { OperationDeps } from '../operation-deps.ts';
import type { Result } from '../result.ts';
import { approveEntityMergeProposal } from './approve-entity-merge-proposal.ts';
import { approveProposedChange } from './approve-proposed-change.ts';
import type { DecideProposalInput } from './decide-proposal-inputs.ts';
import { createTwoPatientMemory, MERGE_NAMESPACE, proposedMergeId } from './merge-proposal-test-memory.ts';
import { proposeChange } from './propose-change.ts';
import { recordFacts } from './record-facts.ts';
import { createProposalMemory, day, NAMESPACE, note, postgres } from './proposal-test-memory.ts';
import { rejectEntityMergeProposal } from './reject-entity-merge-proposal.ts';
import { rejectProposedChange } from './reject-proposed-change.ts';

type Decide = (deps: OperationDeps, input: DecideProposalInput) => Promise<Result<unknown>>;

/** Stores an invented caller of the namespace, an approver or not. */
async function storeCaller(
  deps: OperationDeps,
  namespace: string,
  id: string,
  canApprove: boolean,
  accessLabels: readonly string[] = [],
): Promise<Caller> {
  const caller: Caller = {
    id,
    namespace,
    name: `Invented clinician ${id}`,
    accessLabels,
    canApprove,
    createdAt: day('2026-01-01'),
    revokedAt: null,
  };
  const token = {
    id: `t-${id}`,
    callerId: id,
    namespace,
    digest: id.padEnd(64, '0').replace(/[^0-9a-f]/gu, '0'),
    createdAt: caller.createdAt,
    revokedAt: null,
  };
  const created = await deps.store.createCaller({ caller, token });
  if (!created.ok) throw new Error(created.error.message);
  return caller;
}

/**
 * A pending proposal that the approver c-proposer's request made, three other callers, and a way
 * to read whether the proposal is still pending.
 */
type Setting = {
  readonly deps: OperationDeps;
  readonly namespace: string;
  readonly proposalId: string;
  readonly callers: Readonly<Record<'proposer' | 'approver' | 'notApprover', Caller>>;
  readonly isPending: () => Promise<boolean>;
};

async function proposedChangeSetting(): Promise<Setting> {
  const memory = await createProposalMemory();
  const deps = memory.on('2026-04-02');
  const callers = {
    proposer: await storeCaller(deps, NAMESPACE, 'c-proposer', true),
    approver: await storeCaller(deps, NAMESPACE, 'c-approver', true),
    notApprover: await storeCaller(deps, NAMESPACE, 'c-other', false),
  };
  const proposed = await proposeChange(
    { ...deps, caller: callers.proposer },
    {
      namespace: NAMESPACE,
      trigger: 'agent',
      reasonCode: 'judged_ended',
      storedFactId: memory.storedFactId,
      supersession: { kind: 'succession', changedAt: day('2026-03-15') },
      newFact: postgres('16'),
      source: note('We upgraded to PostgreSQL 16 on 15 March.'),
    },
  );
  if (!proposed.ok) throw new Error(proposed.error.message);
  const isPending = async () => {
    const pending = await deps.store.listPendingProposals({ namespace: NAMESPACE, access: null });
    return pending.ok && pending.value.length === 1;
  };
  return { deps, namespace: NAMESPACE, proposalId: proposed.value.proposalId, callers, isPending };
}

async function mergeProposalSetting(): Promise<Setting> {
  const base = await createTwoPatientMemory();
  const callers = {
    proposer: await storeCaller(base, MERGE_NAMESPACE, 'c-proposer', true),
    approver: await storeCaller(base, MERGE_NAMESPACE, 'c-approver', true),
    notApprover: await storeCaller(base, MERGE_NAMESPACE, 'c-other', false),
  };
  const proposalId = await proposedMergeId({ ...base, caller: callers.proposer });
  const isPending = async () => {
    const listed = await base.store.listEntityMergeProposals({ namespace: MERGE_NAMESPACE });
    return listed.ok && listed.value.every((proposal) => proposal.state === 'pending');
  };
  return { deps: base, namespace: MERGE_NAMESPACE, proposalId, callers, isPending };
}

const OPERATIONS: readonly (readonly [string, Decide, () => Promise<Setting>])[] = [
  ['approveProposedChange', approveProposedChange, proposedChangeSetting],
  ['rejectProposedChange', rejectProposedChange, proposedChangeSetting],
  ['approveEntityMergeProposal', approveEntityMergeProposal, mergeProposalSetting],
  ['rejectEntityMergeProposal', rejectEntityMergeProposal, mergeProposalSetting],
];

describe.each(OPERATIONS)('%s for a caller', (_name, decide, makeSetting) => {
  const decideAs = (setting: Setting, caller: Caller | null) =>
    decide(
      { ...setting.deps, caller },
      { namespace: setting.namespace, proposalId: setting.proposalId, trigger: 'person' },
    );

  it('refuses a caller that is not an approver with forbidden, and leaves the proposal pending', async () => {
    const setting = await makeSetting();

    const decided = await decideAs(setting, setting.callers.notApprover);

    expect(decided.ok ? null : decided.error.code).toBe('forbidden');
    expect(await setting.isPending()).toBe(true);
  });

  it('refuses the approver whose own request made the proposal, and leaves it pending', async () => {
    const setting = await makeSetting();

    const decided = await decideAs(setting, setting.callers.proposer);

    expect(decided.ok ? null : decided.error.code).toBe('forbidden');
    expect(await setting.isPending()).toBe(true);
  });

  it('lets another approver decide, and names it on the decision', async () => {
    const setting = await makeSetting();

    const decided = await decideAs(setting, setting.callers.approver);
    const entries = await setting.deps.store.listAuditEntries({
      namespace: setting.namespace,
      targetKind: 'proposal',
      targetId: setting.proposalId,
    });

    expect(decided.ok).toBe(true);
    expect(await setting.isPending()).toBe(false);
    expect(entries.ok && entries.value.map((entry) => [entry.action, entry.callerId])).toEqual([
      ['proposal.recorded', 'c-proposer'],
      [expect.stringMatching(/^proposal\.(approved|rejected)$/u), 'c-approver'],
    ]);
  });

  it('lets a person with no caller decide, as the command does', async () => {
    const setting = await makeSetting();

    const decided = await decideAs(setting, null);

    expect(decided.ok).toBe(true);
  });
});

describe('a decision by a caller over facts it may not read (ADR 0042)', () => {
  /** A proposal, made for c-proposer, to retract a fact from a psychiatry note, and an approver of cardiology. */
  async function proposeOverPsychiatry() {
    const memory = await createProposalMemory();
    const deps = memory.on('2026-04-02');
    const proposer = await storeCaller(deps, NAMESPACE, 'c-proposer', true);
    const approver = await storeCaller(deps, NAMESPACE, 'c-ward', true, ['ward:cardiology']);
    const labelled = await recordFacts(deps, {
      namespace: NAMESPACE,
      trigger: 'agent',
      reasonCode: 'stated',
      source: { ...note('An invented psychiatry note.'), accessLabel: 'ward:psychiatry' },
      drafts: [
        { ...postgres('15', day('2025-01-01')), fact: { ...postgres('15').fact, predicate: 'depends_on' } },
      ],
      restatedFactIds: [],
    });
    if (!labelled.ok) throw new Error(labelled.error.message);
    const storedFactId = labelled.value.factIds[0];
    if (storedFactId === undefined) throw new Error('No fact was recorded.');
    const proposed = await proposeChange(
      { ...deps, caller: proposer },
      {
        namespace: NAMESPACE,
        trigger: 'agent',
        reasonCode: 'judged_ended',
        storedFactId,
        supersession: { kind: 'retraction' },
        newFact: null,
        source: note('It was never so.'),
      },
    );
    if (!proposed.ok) throw new Error(proposed.error.message);
    return { deps, approver, proposalId: proposed.value.proposalId };
  }

  it('answers not_found for a proposed change whose stored fact the approver may not read, as the list hides it', async () => {
    const { deps, approver, proposalId } = await proposeOverPsychiatry();

    const decided = await approveProposedChange(
      { ...deps, caller: approver },
      { namespace: NAMESPACE, proposalId, trigger: 'person' },
    );

    expect(decided.ok ? null : decided.error.code).toBe('not_found');
  });

  it('answers not_found, not already_exists, for a decided proposal whose stored fact the approver may not read', async () => {
    const { deps, approver, proposalId } = await proposeOverPsychiatry();
    await rejectProposedChange(deps, { namespace: NAMESPACE, proposalId, trigger: 'person' });

    const decided = await approveProposedChange(
      { ...deps, caller: approver },
      { namespace: NAMESPACE, proposalId, trigger: 'person' },
    );

    expect(decided.ok ? null : decided.error.code).toBe('not_found');
  });

  it('refuses a merge with forbidden when the approver may not read every fact of the two entities', async () => {
    const deps = await createTwoPatientMemory();
    const approver = await storeCaller(deps, MERGE_NAMESPACE, 'c-ward', true, ['ward:cardiology']);
    const labelled = await recordFacts(deps, {
      namespace: MERGE_NAMESPACE,
      trigger: 'person',
      reasonCode: 'stated',
      source: {
        kind: 'agent_note',
        locator: null,
        version: null,
        content: 'An invented psychiatry note.',
        observedAt: deps.now(),
        accessLabel: 'ward:psychiatry',
      },
      drafts: [
        {
          fact: {
            subjectEntityId: 'e-patient-a2',
            predicate: 'depends_on',
            object: { kind: 'value', value: 'an invented medication' },
            statement: 'Invented Patient A. takes an invented medication.',
            confidence: 1,
            validFrom: null,
            validTo: null,
          },
          newEntities: [],
        },
      ],
      restatedFactIds: [],
    });
    if (!labelled.ok) throw new Error(labelled.error.message);
    const proposalId = await proposedMergeId(deps);

    const decided = await approveEntityMergeProposal(
      { ...deps, caller: approver },
      { namespace: MERGE_NAMESPACE, proposalId, trigger: 'person' },
    );
    const listed = await deps.store.listEntityMergeProposals({ namespace: MERGE_NAMESPACE });

    expect(decided.ok ? null : decided.error.code).toBe('forbidden');
    expect(listed.ok && listed.value.map((proposal) => proposal.state)).toEqual(['pending']);
  });
});
