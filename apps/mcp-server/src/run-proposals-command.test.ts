// The merge proposals in the proposals command (FL-117, ADR 0037), on an in-memory store. Every
// patient here is invented. The proposals of a stored fact are tested end to end in
// proposals-command.test.ts.
import { createTestDeps, proposeEntityMerge } from '@kronomind/core';
import { describe, expect, it } from 'vitest';
import { runProposalsCommand } from './run-proposals-command.ts';

const NAMESPACE = 'patients:invented';

async function createSession() {
  const deps = createTestDeps({ now: '2026-06-01' });
  const created = await deps.store.commit({
    namespace: NAMESPACE,
    operationId: 'op-entities',
    operation: 'remember',
    trigger: 'person',
    callerId: null,
    reasonCode: 'stated',
    explainedBySourceId: null,
    occurredAt: deps.now(),
    changes: [
      {
        kind: 'create_entity',
        entity: {
          id: 'e-a',
          namespace: NAMESPACE,
          type: 'repository',
          name: 'Invented Patient A',
          createdAt: deps.now(),
        },
      },
      {
        kind: 'create_entity',
        entity: {
          id: 'e-a2',
          namespace: NAMESPACE,
          type: 'repository',
          name: 'Invented Patient A.',
          createdAt: deps.now(),
        },
      },
    ],
  });
  if (!created.ok) throw new Error(created.error.message);
  const proposed = await proposeEntityMerge(deps, {
    namespace: NAMESPACE,
    trigger: 'maintenance',
    reasonCode: 'same_entity',
    fromEntityId: 'e-a2',
    intoEntityId: 'e-a',
  });
  if (!proposed.ok) throw new Error(proposed.error.message);
  const lines: string[] = [];
  const run = (command: Parameters<typeof runProposalsCommand>[1]) =>
    runProposalsCommand({ ...deps, namespace: NAMESPACE, write: (line) => lines.push(line) }, command);
  return { store: deps.store, proposalId: proposed.value.proposalId, lines, run };
}

describe('the proposals command, for merge proposals', () => {
  it('lists a pending merge proposal with the names of both entities', async () => {
    const session = await createSession();

    const code = await session.run({ kind: 'list_proposals' });

    expect(code).toBe(0);
    expect(session.lines).toEqual([
      `${session.proposalId}\tmerge\t2026-06-01T00:00:00.000Z\te-a2\tInvented Patient A.\tinto\te-a\tInvented Patient A`,
    ]);
  });

  it('approves a merge proposal as a person, which merges the two entities', async () => {
    const session = await createSession();

    const code = await session.run({ kind: 'approve_proposal', proposalId: session.proposalId });
    const merges = await session.store.listEntityMerges({ namespace: NAMESPACE });

    expect(code).toBe(0);
    expect(session.lines[0]).toBe(`Approved ${session.proposalId}.`);
    expect(
      merges.ok && merges.value.map(({ fromEntityId, intoEntityId }) => [fromEntityId, intoEntityId]),
    ).toEqual([['e-a2', 'e-a']]);
  });

  it('rejects a merge proposal, merges nothing, and no longer lists it', async () => {
    const session = await createSession();

    const code = await session.run({ kind: 'reject_proposal', proposalId: session.proposalId });
    session.lines.length = 0;
    await session.run({ kind: 'list_proposals' });
    const merges = await session.store.listEntityMerges({ namespace: NAMESPACE });

    expect(code).toBe(0);
    expect(session.lines).toEqual(['No pending proposals.']);
    expect(merges.ok && merges.value).toEqual([]);
  });
});
