// FL-143, ADR 0043 and ADR 0045: an invented discharge letter, remembered over the HTTP API and
// then amended, on the SQLite store and, when KRONOMIND_TEST_POSTGRES_URL names a database, on
// Postgres. The hospital, patient, letters and doses are invented; Kronomind is not ready for
// patient data. The extractor's and the judge's answers are scripted, written by hand, not
// recorded from a model (Q-96).
import { healthcareDomain } from '@kronomind/adapters';
import {
  type ConflictJudge,
  createFakeEmbedder,
  createTestDeps,
  digestToken,
  type MemoryStore,
  parseDateInput,
  type Timestamp,
} from '@kronomind/core';
import { dropPostgresSchema, openPostgresMemoryStore, openSqliteMemoryStore } from '@kronomind/storage';
import { FactHistoryOutputSchema } from '@kronomind/transport-json';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createApi } from './create-api.ts';

const NAMESPACE = 'hospital:invented';
const TOKENS = {
  worker: `kmt_${'W'.repeat(43)}`,
  clinician: `kmt_${'K'.repeat(43)}`,
} as const;
type Who = keyof typeof TOKENS;

/** The document worker, which posts letters, and a clinician who approves. */
const CALLERS: readonly (readonly [Who, string, boolean])[] = [
  ['worker', 'c-worker', false],
  ['clinician', 'c-clinician', true],
];

const LOCATOR = 'invented-general-hospital/discharge/invented-a';
const USE = { type: 'medication_use', name: 'Patient/invented-a metformin' } as const;
const PATIENT = { type: 'patient', name: 'Patient/invented-a' } as const;

const LETTERS = {
  '1': 'INVENTED DATA, not a real patient. Discharge letter, Invented General Hospital, written 2026-03-20. Invented Patient A (Patient/invented-a) takes metformin 500 mg twice daily since 2026-01-10.',
  '2': 'INVENTED DATA, not a real patient. Discharge letter, version 2, amended 2026-04-12. Invented Patient A (Patient/invented-a) takes metformin. The dose was raised to 1000 mg twice daily on 2026-04-01.',
  '3': 'INVENTED DATA, not a real patient. Discharge letter, version 3, amended 2026-04-14. Invented Patient A (Patient/invented-a) takes metformin. The dose was raised to 750 mg twice daily on 2026-04-01.',
} as const;
type Version = keyof typeof LETTERS;

/** What the extractor is scripted to read from each version: the dose, from its date, and its use. */
function scriptedExtraction(dose: string, from: string) {
  return {
    facts: [
      {
        subject: USE,
        predicate: 'dosed_as',
        object: { value: dose },
        statement: `Invented Patient A takes metformin ${dose}.`,
        confidence: 0.9,
        valid_from: from,
        valid_to: null,
      },
      {
        subject: USE,
        predicate: 'medication_use_of',
        object: PATIENT,
        statement: 'Invented Patient A has a metformin use.',
        confidence: 0.9,
        valid_from: null,
        valid_to: null,
      },
    ],
  };
}
const EXTRACTIONS: Readonly<Record<Version, unknown>> = {
  '1': scriptedExtraction('500 mg twice daily', '2026-01-10'),
  '2': scriptedExtraction('1000 mg twice daily', '2026-04-01'),
  '3': scriptedExtraction('750 mg twice daily', '2026-04-01'),
};

function at(date: string): Timestamp {
  const parsed = parseDateInput(date);
  if (!parsed.ok) throw new Error(parsed.error.message);
  return parsed.value;
}

/** The judge, scripted to call the stored dose ended on 1 April, when each later letter says it changed. */
const judge: ConflictJudge = () =>
  Promise.resolve({ ok: true, value: [{ kind: 'succession', changedAt: at('2026-04-01') }] });

const embedder = createFakeEmbedder();
const POSTGRES_TEST_URL = process.env.KRONOMIND_TEST_POSTGRES_URL || null;
const SCHEMA = `api_letter_${process.pid}`;
let schemaCount = 0;

const STORES: readonly (readonly [string, () => Promise<MemoryStore>])[] = [
  [
    'the SQLite store',
    async () => {
      const opened = openSqliteMemoryStore({
        path: ':memory:',
        embeddingModel: embedder.model,
        embeddingDimensions: embedder.dimensions,
      });
      if (!opened.ok) throw new Error(opened.error.message);
      return opened.value;
    },
  ],
  ...(POSTGRES_TEST_URL === null
    ? []
    : ([
        [
          'the Postgres store',
          async () => {
            schemaCount += 1;
            const opened = await openPostgresMemoryStore({
              connectionString: POSTGRES_TEST_URL,
              schema: `${SCHEMA}_${schemaCount}`,
              embeddingModel: embedder.model,
              embeddingDimensions: embedder.dimensions,
            });
            if (!opened.ok) throw new Error(opened.error.message);
            return opened.value;
          },
        ],
      ] as const)),
];

const opened: MemoryStore[] = [];
afterEach(async () => {
  for (const store of opened.splice(0)) await store.close();
});
afterAll(async () => {
  if (POSTGRES_TEST_URL === null) return;
  for (let count = 1; count <= schemaCount; count += 1) {
    await dropPostgresSchema({ connectionString: POSTGRES_TEST_URL, schema: `${SCHEMA}_${count}` });
  }
});

const RememberedSchema = z.object({
  skipped: z.array(z.object({ reason: z.string(), proposal_id: z.string().nullable() })),
});

/**
 * One hospital on one store, whose worker posts the given versions of the letter, in order. The
 * scripted LLM gives each version's extraction in the same order.
 */
async function createHospital(openStore: () => Promise<MemoryStore>, versions: readonly Version[]) {
  const store = await openStore();
  opened.push(store);
  const deps = createTestDeps({
    now: '2026-06-01',
    domain: healthcareDomain,
    store,
    llmResponses: versions.map((version) => EXTRACTIONS[version]),
  });
  for (const [who, id, canApprove] of CALLERS) {
    const created = await store.createCaller({
      caller: {
        id,
        namespace: NAMESPACE,
        name: `Invented ${who}`,
        accessLabels: [],
        canApprove,
        createdAt: deps.now(),
        revokedAt: null,
      },
      token: {
        id: `t-${id}`,
        callerId: id,
        namespace: NAMESPACE,
        digest: await digestToken(TOKENS[who]),
        createdAt: deps.now(),
        revokedAt: null,
      },
    });
    if (!created.ok) throw new Error(created.error.message);
  }
  const app = createApi({ ...deps, embedder, judge, log: () => {} });
  const send = (who: Who, method: 'GET' | 'POST', rest: string, body?: unknown) =>
    app.request(`/n/${encodeURIComponent(NAMESPACE)}/${rest}`, {
      method,
      headers: {
        authorization: `Bearer ${TOKENS[who]}`,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  const proposalIds: string[] = [];
  for (const version of versions) {
    const response = await send('worker', 'POST', 'documents', {
      text: LETTERS[version],
      locator: LOCATOR,
      version,
      kind: 'document',
    });
    const body = RememberedSchema.parse(await response.json());
    for (const skipped of body.skipped)
      if (skipped.proposal_id !== null) proposalIds.push(skipped.proposal_id);
  }

  /** The dose valid on a day, as known now, with the version of each of its sources. */
  const readDose = async (day: string) => {
    const use = await store.findEntities({ namespace: NAMESPACE, name: USE.name, type: USE.type });
    const useId = use.ok ? use.value[0]?.id : undefined;
    if (useId === undefined) throw new Error('The medication use was not recorded.');
    const facts = await store.listFacts({
      namespace: NAMESPACE,
      subjectEntityId: useId,
      predicate: 'dosed_as',
      touchingEntityIds: null,
      supersededByFactId: null,
      time: { validAt: at(day), knownAt: deps.now() },
      limit: 10,
      access: null,
    });
    if (!facts.ok) throw new Error(facts.error.message);
    return facts.value.map((found) => ({
      factId: found.fact.id,
      dose: 'value' in found.fact.object ? found.fact.object.value : null,
      versions: found.sources.map((source) => source.version),
    }));
  };
  return { send, proposalIds, readDose };
}

describe.each(STORES)('an invented discharge letter amended through the API, on %s', (_name, openStore) => {
  it('keeps the dose of version 1 for now while the change of version 2 waits for a person', async () => {
    const hospital = await createHospital(openStore, ['1', '2']);

    const now = await hospital.readDose('2026-06-01');

    expect(hospital.proposalIds).toHaveLength(1);
    expect(now).toMatchObject([{ dose: '500 mg twice daily', versions: ['1'] }]);
  });

  it('after approval, gives the dose of version 1 before the change, ended on the word of version 2, and that of version 2 for now', async () => {
    const hospital = await createHospital(openStore, ['1', '2']);

    const approved = await hospital.send('clinician', 'POST', `proposals/${hospital.proposalIds[0]}/approve`);

    expect(approved.status).toBe(200);
    expect([await hospital.readDose('2026-03-01'), await hospital.readDose('2026-06-01')]).toMatchObject([
      [{ dose: '500 mg twice daily', versions: ['1', '2'] }],
      [{ dose: '1000 mg twice daily', versions: ['2'] }],
    ]);
  });

  it('after a rejection, keeps the dose of version 1, with the rejection in its history', async () => {
    const hospital = await createHospital(openStore, ['1', '2']);
    const before = await hospital.readDose('2026-06-01');

    await hospital.send('clinician', 'POST', `proposals/${hospital.proposalIds[0]}/reject`);
    const history = FactHistoryOutputSchema.parse(
      await (
        await hospital.send(
          'clinician',
          'GET',
          `facts/${encodeURIComponent(before[0]?.factId ?? '')}/history`,
        )
      ).json(),
    );

    expect(await hospital.readDose('2026-06-01')).toEqual(before);
    expect(history.entries[0]?.changes.map((change) => [change.action, change.caller_id])).toEqual([
      ['fact.recorded', 'c-worker'],
      ['proposal.recorded', 'c-worker'],
      ['proposal.rejected', 'c-clinician'],
    ]);
  });

  it('makes a second proposal from version 3 while the first waits, and answers 409 to the later approval', async () => {
    const hospital = await createHospital(openStore, ['1', '2', '3']);
    const [fromVersion2, fromVersion3] = hospital.proposalIds;

    const first = await hospital.send('clinician', 'POST', `proposals/${fromVersion2}/approve`);
    const second = await hospital.send('clinician', 'POST', `proposals/${fromVersion3}/approve`);

    expect([hospital.proposalIds.length, first.status, second.status]).toEqual([2, 200, 409]);
    expect(z.object({ error: z.object({ code: z.string() }) }).parse(await second.json()).error.code).toBe(
      'already_invalidated',
    );
  });
});
