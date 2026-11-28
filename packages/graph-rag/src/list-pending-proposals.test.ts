import {
  createTestCaller,
  createTestDeps,
  type FactId,
  type NewSource,
  type OperationDeps,
  parseDateInput,
  proposeChange,
  recordFacts,
  type Timestamp,
} from '@kronomind/core';
import { describe, expect, it } from 'vitest';
import { listPendingProposals } from './list-pending-proposals.ts';

const NAMESPACE = 'shop-api';
const SHOP = { id: 'e-shop', type: 'repository', name: 'shop-api' };

function at(date: string): Timestamp {
  const parsed = parseDateInput(date);
  if (!parsed.ok) throw new Error(parsed.error.message);
  return parsed.value;
}

/** A note from an agent, observed on 2026-01-10, open unless it carries a label. */
function note(content: string, accessLabel?: string): NewSource {
  const open: NewSource = {
    kind: 'agent_note',
    locator: null,
    version: null,
    content,
    observedAt: at('2026-01-10'),
  };
  return accessLabel === undefined ? open : { ...open, accessLabel };
}

/** Records one dependency of the shop API from one note, and proposes to retract it. */
async function recordAndPropose(deps: OperationDeps, value: string, source: NewSource): Promise<FactId> {
  const recorded = await recordFacts(deps, {
    namespace: NAMESPACE,
    trigger: 'agent',
    reasonCode: 'stated',
    source,
    drafts: [
      {
        fact: {
          subjectEntityId: SHOP.id,
          predicate: 'depends_on',
          object: { kind: 'value', value },
          statement: `The shop API depends on ${value}.`,
          confidence: 0.9,
          validFrom: null,
          validTo: null,
        },
        newEntities: value === 'redis' ? [SHOP] : [],
      },
    ],
    restatedFactIds: [],
  });
  if (!recorded.ok) throw new Error(recorded.error.message);
  const [factId] = recorded.value.factIds;
  if (factId === undefined) throw new Error('No fact was recorded.');
  const proposed = await proposeChange(deps, {
    namespace: NAMESPACE,
    trigger: 'maintenance',
    reasonCode: 'judged_wrong',
    storedFactId: factId,
    supersession: { kind: 'retraction' },
    newFact: null,
    source: note(`Retract ${value}.`),
  });
  if (!proposed.ok) throw new Error(proposed.error.message);
  return factId;
}

describe('listPendingProposals', () => {
  it('lists to a caller the pending proposals it may read, and records the facts they would change', async () => {
    const deps = createTestDeps({ now: '2026-01-10' });
    const open = await recordAndPropose(deps, 'redis', note('The shop API depends on redis.'));
    await recordAndPropose(deps, 'stripe', note('A billing team note.', 'team:billing'));
    const caller = await createTestCaller(deps.store, { namespace: NAMESPACE, accessLabels: [] });

    const listed = await listPendingProposals({ ...deps, caller }, { namespace: NAMESPACE });
    const records = await deps.store.listReadRecords({
      namespace: NAMESPACE,
      callerId: caller.id,
      factId: null,
      readFrom: null,
      readUntil: null,
      limit: 10,
    });

    expect(listed.ok && listed.value.proposals.map((pending) => pending.storedFact.fact.id)).toEqual([open]);
    expect(
      records.ok && records.value.map(({ kind, outcome, factIds }) => ({ kind, outcome, factIds })),
    ).toEqual([{ kind: 'list_proposals', outcome: 'ok', factIds: [open] }]);
  });

  it('lists every pending proposal for no caller, and records nothing', async () => {
    const deps = createTestDeps({ now: '2026-01-10' });
    await recordAndPropose(deps, 'redis', note('The shop API depends on redis.'));
    await recordAndPropose(deps, 'stripe', note('A billing team note.', 'team:billing'));

    const listed = await listPendingProposals(deps, { namespace: NAMESPACE });
    const records = await deps.store.listReadRecords({
      namespace: NAMESPACE,
      callerId: null,
      factId: null,
      readFrom: null,
      readUntil: null,
      limit: 10,
    });

    expect(listed.ok && listed.value.proposals).toHaveLength(2);
    expect(records.ok && records.value).toEqual([]);
  });
});
