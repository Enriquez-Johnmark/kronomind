// The reads command of FL-109, on an in-memory store. Every caller here is invented.
import {
  createTestCaller,
  createTestDeps,
  parseDateInput,
  type ReadRecord,
  type Timestamp,
} from '@kronomind/core';
import { describe, expect, it } from 'vitest';
import { runReadsCommand } from './run-reads-command.ts';

const NAMESPACE = 'patients:invented';

function at(date: string): Timestamp {
  const parsed = parseDateInput(date);
  if (!parsed.ok) throw new Error(parsed.error.message);
  return parsed.value;
}

async function createSession() {
  const base = createTestDeps({ now: '2026-06-01' });
  const caller = await createTestCaller(base.store, { namespace: NAMESPACE, accessLabels: ['ward:a'] });
  const record = (id: string, readAt: string, fields: Partial<ReadRecord> = {}): ReadRecord => ({
    id,
    namespace: NAMESPACE,
    callerId: caller.id,
    readAt: at(readAt),
    kind: 'recall',
    outcome: 'ok',
    factIds: ['f-1', 'f-2'],
    ...fields,
  });
  const lines: string[] = [];
  const run = (command: Parameters<typeof runReadsCommand>[1]) =>
    runReadsCommand({ store: base.store, namespace: NAMESPACE, write: (line) => lines.push(line) }, command);
  return { store: base.store, caller, record, lines, run };
}

const EVERY_READ = {
  kind: 'list_reads',
  callerId: null,
  factId: null,
  readFrom: null,
  readUntil: null,
  limit: 100,
} as const;

describe('the reads command', () => {
  it('lists the read records newest first, one line each: when, who, what, how it ended, and the facts', async () => {
    const session = await createSession();
    for (const record of [
      session.record('r-1', '2026-06-01'),
      session.record('r-2', '2026-06-02', {
        callerId: null,
        kind: 'refused',
        outcome: 'unauthorized',
        factIds: [],
      }),
    ]) {
      expect((await session.store.recordRead(record)).ok).toBe(true);
    }

    const code = await session.run(EVERY_READ);

    expect(code).toBe(0);
    expect(session.lines).toEqual([
      '2026-06-02T00:00:00.000Z\t-\trefused\tunauthorized\t-',
      `2026-06-01T00:00:00.000Z\t${session.caller.id}\trecall\tok\tf-1,f-2`,
    ]);
  });

  it('lists only the reads of the given fact', async () => {
    const session = await createSession();
    await session.store.recordRead(session.record('r-1', '2026-06-01', { factIds: ['f-1'] }));
    await session.store.recordRead(session.record('r-2', '2026-06-02', { factIds: ['f-3'] }));

    await session.run({ ...EVERY_READ, factId: 'f-3' });

    expect(session.lines).toEqual([`2026-06-02T00:00:00.000Z\t${session.caller.id}\trecall\tok\tf-3`]);
  });

  it('says so when no read matches', async () => {
    const session = await createSession();

    const code = await session.run(EVERY_READ);

    expect(code).toBe(0);
    expect(session.lines).toEqual(['No read records in patients:invented match.']);
  });
});
