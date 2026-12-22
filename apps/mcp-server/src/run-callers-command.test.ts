// The callers command of FL-106, on an in-memory store. Every caller here is invented.
import { createTestDeps, digestToken } from '@kronomind/core';
import { checkForSecrets } from '@kronomind/graph-rag';
import { describe, expect, it } from 'vitest';
import { runCallersCommand } from './run-callers-command.ts';

const NAMESPACE = 'patients:invented';
const TOKEN = /kmt_[A-Za-z0-9_-]{43}/u;

function createSession() {
  const base = createTestDeps({ now: '2026-06-01' });
  const lines: string[] = [];
  const run = (command: Parameters<typeof runCallersCommand>[1]) =>
    runCallersCommand({ ...base, namespace: NAMESPACE, write: (line) => lines.push(line) }, command);
  return { store: base.store, lines, run };
}

describe('the callers command', () => {
  it('creates a caller, prints its token once, and stores only the digest of the token', async () => {
    const session = createSession();

    const code = await session.run({
      kind: 'add_caller',
      name: 'Invented clinician A',
      accessLabels: ['ward:a'],
      canApprove: false,
    });

    expect(code).toBe(0);
    const printed = session.lines.join('\n').match(TOKEN)?.[0];
    if (printed === undefined) throw new Error('No token was printed.');
    const found = await session.store.findCallerByTokenDigest({
      namespace: NAMESPACE,
      digest: await digestToken(printed),
    });
    expect(found.ok && found.value?.name).toBe('Invented clinician A');
    expect(found.ok && found.value?.accessLabels).toEqual(['ward:a']);
  });

  it('lists callers and their tokens without printing a token or a digest', async () => {
    const session = createSession();
    await session.run({
      kind: 'add_caller',
      name: 'Invented clinician A',
      accessLabels: [],
      canApprove: false,
    });
    const printed = session.lines.join('\n').match(TOKEN)?.[0] ?? '';
    session.lines.length = 0;

    const code = await session.run({ kind: 'list_callers' });

    const listing = session.lines.join('\n');
    expect(code).toBe(0);
    expect(listing).toContain('Invented clinician A');
    expect(listing).not.toMatch(TOKEN);
    expect(listing).not.toContain(await digestToken(printed));
  });

  it('creates an approver, and lists it as one (ADR 0042)', async () => {
    const session = createSession();
    await session.run({
      kind: 'add_caller',
      name: 'Invented clinician A',
      accessLabels: [],
      canApprove: true,
    });
    const printed = session.lines.join('\n').match(TOKEN)?.[0] ?? '';
    session.lines.length = 0;

    await session.run({ kind: 'list_callers' });

    const found = await session.store.findCallerByTokenDigest({
      namespace: NAMESPACE,
      digest: await digestToken(printed),
    });
    expect(found.ok && found.value?.canApprove).toBe(true);
    expect(session.lines[0]?.split('\t')[3]).toBe('approver');
  });

  it('issues a second token, and after revoking the caller neither token finds it', async () => {
    const session = createSession();
    await session.run({
      kind: 'add_caller',
      name: 'Invented clinician A',
      accessLabels: [],
      canApprove: false,
    });
    const listed = await session.store.listCallers({ namespace: NAMESPACE });
    const callerId = listed.ok ? (listed.value[0]?.caller.id ?? '') : '';
    await session.run({ kind: 'add_caller_token', callerId });
    const tokens = [...session.lines.join('\n').matchAll(new RegExp(TOKEN, 'gu'))].map((match) => match[0]);

    const code = await session.run({ kind: 'revoke_caller', callerId });

    expect([code, tokens.length]).toEqual([0, 2]);
    for (const token of tokens) {
      const found = await session.store.findCallerByTokenDigest({
        namespace: NAMESPACE,
        digest: await digestToken(token),
      });
      expect(found.ok && found.value).toBeNull();
    }
  });

  it('exits with 1 and the error code when the caller to revoke does not exist', async () => {
    const session = createSession();

    const code = await session.run({ kind: 'revoke_caller', callerId: 'c-missing' });

    expect(code).toBe(1);
    expect(session.lines[0]?.startsWith('not_found:')).toBe(true);
  });

  it('prints a token that the secret check refuses, so a token pasted into a note is never stored', async () => {
    const session = createSession();
    await session.run({
      kind: 'add_caller',
      name: 'Invented clinician A',
      accessLabels: [],
      canApprove: false,
    });
    const printed = session.lines.join('\n').match(TOKEN)?.[0] ?? '';

    const checked = checkForSecrets([{ name: 'text', value: `Use ${printed} for the API.` }]);

    expect(checked.ok ? null : checked.error.code).toBe('invalid_input');
  });
});
