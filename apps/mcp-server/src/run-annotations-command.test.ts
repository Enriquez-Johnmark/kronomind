// The annotations command of FL-116, on an in-memory store. Every record here is invented.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createTestDeps, recordFacts } from '@kronomind/core';
import { afterEach, describe, expect, it } from 'vitest';
import { runAnnotationsCommand } from './run-annotations-command.ts';

const NAMESPACE = 'patients:invented';
const directories: string[] = [];
afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

/** A file with this text in a new directory. */
function fileWith(text: string): string {
  const directory = mkdtempSync(join(tmpdir(), 'kronomind-annotation-'));
  directories.push(directory);
  const path = join(directory, 'text.txt');
  writeFileSync(path, text);
  return path;
}

async function createSession() {
  const deps = createTestDeps({ now: '2026-06-01' });
  const recorded = await recordFacts(deps, {
    namespace: NAMESPACE,
    trigger: 'person',
    reasonCode: 'stated',
    source: {
      kind: 'agent_note',
      locator: null,
      version: null,
      content: 'An invented note.',
      observedAt: deps.now(),
    },
    drafts: [
      {
        fact: {
          subjectEntityId: 'e-patient',
          predicate: 'depends_on',
          object: { kind: 'value', value: 'penicillin' },
          statement: 'Invented Patient A is allergic to penicillin.',
          confidence: 1,
          validFrom: null,
          validTo: null,
        },
        newEntities: [{ id: 'e-patient', type: 'repository', name: 'Invented Patient A' }],
      },
    ],
    restatedFactIds: [],
  });
  if (!recorded.ok) throw new Error(recorded.error.message);
  const lines: string[] = [];
  const run = (command: Parameters<typeof runAnnotationsCommand>[1]) =>
    runAnnotationsCommand({ ...deps, namespace: NAMESPACE, write: (line) => lines.push(line) }, command);
  return { factId: recorded.value.factIds[0] ?? '', lines, run };
}

describe('the annotations command', () => {
  it('adds an annotation from a file and lists it with its kind and text', async () => {
    const session = await createSession();

    const added = await session.run({
      kind: 'add_annotation',
      factId: session.factId,
      annotationKind: 'amendment_request',
      path: fileWith('The allergy is wrong.'),
    });
    session.lines.length = 0;
    const listed = await session.run({ kind: 'list_annotations', factId: session.factId });

    expect([added, listed]).toEqual([0, 0]);
    expect(session.lines).toHaveLength(1);
    expect(session.lines[0]).toMatch(
      /^2026-06-01T00:00:00\.000Z\tamendment_request\t\S+\tThe allergy is wrong\.$/u,
    );
  });

  it('exits with 1 and the error code for an annotation out of order or a file it cannot read', async () => {
    const session = await createSession();

    const outOfOrder = await session.run({
      kind: 'add_annotation',
      factId: session.factId,
      annotationKind: 'rebuttal',
      path: fileWith('A rebuttal.'),
    });
    const noFile = await session.run({
      kind: 'add_annotation',
      factId: session.factId,
      annotationKind: 'amendment_request',
      path: join(tmpdir(), 'kronomind-no-such-file.txt'),
    });

    expect([outOfOrder, noFile]).toEqual([1, 1]);
    expect(session.lines.every((line) => line.startsWith('invalid_input: '))).toBe(true);
  });

  it('says so when a fact has no annotations', async () => {
    const session = await createSession();

    await session.run({ kind: 'list_annotations', factId: session.factId });

    expect(session.lines).toEqual([`The fact ${session.factId} has no annotations.`]);
  });
});
