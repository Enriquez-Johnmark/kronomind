// FL-145, ADR 0044: the Python worker of workers/documents against the real API on a port. It
// runs when KRONOMIND_TEST_WORKER is set, as in CI's worker job, which installs uv; `pnpm check`
// needs no Python and no network. The documents are invented, written by the worker's own
// tests/fixtures.py; Kronomind is not ready for patient data. The extractor's answers are
// scripted, written by hand, not recorded from a model (Q-96).
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { healthcareDomain } from '@kronomind/adapters';
import { createTestDeps, digestToken, type MemoryStore } from '@kronomind/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApi } from './create-api.ts';
import { type StartedApiServer, startApiServer } from './start-api-server.ts';

const run = promisify(execFile);
const WORKER = resolve(import.meta.dirname, '../../../workers/documents');
const NAMESPACE = 'clinic:invented';
const TOKEN = `kmt_${'E'.repeat(43)}`;
const isWorkerTested = process.env.KRONOMIND_TEST_WORKER === '1';
/** The invented lines of tests/fixtures.py, which the text PDF holds exactly. */
const LINES = [
  'INVENTED DATA. Not a real patient.',
  'Discharge letter for Invented Patient A, 2026-05-02.',
  'Metformin 500 mg twice daily was stopped on 2026-05-01.',
  'Allergy to penicillin: entered in error.',
];

/** Each fixture, the kind the worker should give it, and the medication its scripted extraction names. */
const FIXTURES = [
  ['letter.pdf', 'document', 'metformin'],
  ['scan.png', 'scanned_document', 'atorvastatin'],
  ['scan.pdf', 'scanned_document', 'lisinopril'],
] as const;

/** The scripted extraction of one fixture: one invented fact, so that each fact has one source. */
function scriptedExtraction(medication: string) {
  return {
    facts: [
      {
        subject: { type: 'patient', name: 'Patient/invented-a' },
        predicate: 'takes',
        object: { type: 'medication', name: medication },
        statement: `Invented Patient A takes ${medication}.`,
        confidence: 0.9,
        valid_from: null,
        valid_to: null,
      },
    ],
  };
}

if (!isWorkerTested) {
  console.info('The document worker is not tested: KRONOMIND_TEST_WORKER is not set. CI tests it.');
}

describe.runIf(isWorkerTested)('the document worker against the API', () => {
  let store: MemoryStore;
  let server: StartedApiServer;
  let fixtures: string;

  beforeAll(async () => {
    const deps = createTestDeps({
      now: '2026-06-01',
      domain: healthcareDomain,
      llmResponses: FIXTURES.map(([, , medication]) => scriptedExtraction(medication)),
    });
    store = deps.store;
    const created = await store.createCaller({
      caller: {
        id: 'c-worker',
        namespace: NAMESPACE,
        name: 'Invented document worker',
        accessLabels: [],
        canApprove: false,
        createdAt: deps.now(),
        revokedAt: null,
      },
      token: {
        id: 't-worker',
        callerId: 'c-worker',
        namespace: NAMESPACE,
        digest: await digestToken(TOKEN),
        createdAt: deps.now(),
        revokedAt: null,
      },
    });
    if (!created.ok) throw new Error(created.error.message);
    server = await startApiServer(createApi({ ...deps, log: () => {} }), { host: '127.0.0.1', port: 0 });
    fixtures = await mkdtemp(join(tmpdir(), 'kronomind-worker-'));
    await run(
      'uv',
      [
        'run',
        '--locked',
        'python',
        '-c',
        'import pathlib, sys; from tests.fixtures import write_fixtures; write_fixtures(pathlib.Path(sys.argv[1]))',
        fixtures,
      ],
      { cwd: WORKER },
    );
    // In order, so that the scripted LLM gives each fixture its own extraction.
    for (const [name] of FIXTURES) {
      await run(
        'uv',
        [
          'run',
          '--locked',
          'kronomind-documents',
          join(fixtures, name),
          '--namespace',
          NAMESPACE,
          '--locator',
          `invented-clinic/${name}`,
          '--version',
          '1',
        ],
        {
          cwd: WORKER,
          env: {
            ...process.env,
            KRONOMIND_API_URL: `http://127.0.0.1:${server.port}`,
            KRONOMIND_API_TOKEN: TOKEN,
          },
        },
      );
    }
  }, 600_000);

  afterAll(async () => {
    await server?.close();
    if (fixtures !== undefined) await rm(fixtures, { recursive: true, force: true });
  });

  it.each(FIXTURES)(
    'records the fact from %s with the version as its source, of kind %s, holding the hash of the text posted',
    async (name, kind, medication) => {
      const facts = await store.listFacts({
        namespace: NAMESPACE,
        subjectEntityId: null,
        predicate: 'takes',
        touchingEntityIds: null,
        supersededByFactId: null,
        time: 'live',
        limit: 10,
        access: null,
      });
      const fact = facts.ok
        ? facts.value.find((found) => found.fact.statement.includes(medication))
        : undefined;
      const sources = fact?.sources ?? [];

      expect(sources.map(({ kind: found, locator, version }) => [found, locator, version])).toEqual([
        [kind, `invented-clinic/${name}`, '1'],
      ]);
      expect(sources[0]?.contentHash).toBe(
        createHash('sha256')
          .update(sources[0]?.content ?? '')
          .digest('hex'),
      );
      expect(sources[0]?.content?.includes('Invented Patient A')).toBe(true);
    },
  );

  it('posts the text layer of the text PDF exactly', async () => {
    const facts = await store.listFacts({
      namespace: NAMESPACE,
      subjectEntityId: null,
      predicate: 'takes',
      touchingEntityIds: null,
      supersededByFactId: null,
      time: 'live',
      limit: 10,
      access: null,
    });
    const letter = facts.ok
      ? facts.value.find((found) => found.fact.statement.includes('metformin'))
      : undefined;

    expect(letter?.sources[0]?.content).toBe(LINES.join('\n'));
  });
});
