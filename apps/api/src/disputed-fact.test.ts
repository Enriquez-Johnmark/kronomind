// FL-118: a disputed fact and a duplicate record of one invented patient, through the HTTP API,
// on both stores. Every patient, clinician and record below is invented.
import { healthcareDomain, importFhirResources } from '@kronomind/adapters';
import {
  approveEntityMergeProposal,
  createFakeEmbedder,
  createInMemoryStore,
  createTestDeps,
  digestToken,
  type FactId,
  type MemoryStore,
  proposeEntityMerge,
} from '@kronomind/core';
import { openSqliteMemoryStore } from '@kronomind/storage';
import { FactHistoryOutputSchema, RecallOutputSchema } from '@kronomind/transport-json';
import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createApi } from './create-api.ts';

const NAMESPACE = 'patients:invented';
const CLINICIAN_TOKEN = `kmt_${'K'.repeat(43)}`;
const RECORDS_TOKEN = `kmt_${'R'.repeat(43)}`;

/** One invented patient, written by two invented systems in two forms of one reference. */
const RECORDS = [
  {
    resourceType: 'AllergyIntolerance',
    id: 'invented-ai-1',
    clinicalStatus: { coding: [{ code: 'active' }] },
    verificationStatus: { coding: [{ code: 'confirmed' }] },
    code: { text: 'penicillin' },
    patient: { reference: 'Patient/invented-a', display: 'Invented Patient A' },
    onsetDateTime: '2020-04-01',
  },
  {
    resourceType: 'MedicationStatement',
    id: 'invented-ms-1',
    status: 'active',
    medicationCodeableConcept: { text: 'atorvastatin' },
    subject: { reference: 'Patient/Invented_A', display: 'Invented Patient A' },
    effectivePeriod: { start: '2026-01-10' },
  },
];

const STORES: readonly (readonly [string, () => MemoryStore])[] = [
  ['the in-memory store', () => createInMemoryStore()],
  [
    'the SQLite store',
    () => {
      const embedder = createFakeEmbedder();
      const opened = openSqliteMemoryStore({
        path: ':memory:',
        embeddingModel: embedder.model,
        embeddingDimensions: embedder.dimensions,
      });
      if (!opened.ok) throw new Error(opened.error.message);
      return opened.value;
    },
  ],
];

const opened: MemoryStore[] = [];
afterEach(async () => {
  for (const store of opened.splice(0)) await store.close();
});

async function createClinic(openStore: () => MemoryStore) {
  const store = openStore();
  opened.push(store);
  const deps = createTestDeps({ now: '2026-06-01', domain: healthcareDomain, store });
  const imported = await importFhirResources(deps, {
    namespace: NAMESPACE,
    document: RECORDS,
    trigger: 'person',
  });
  if (!imported.ok) throw new Error(imported.error.message);
  const factOf = (resource: string): FactId =>
    imported.value.entries.find((entry) => entry.resource === resource)?.factIds[0] ?? '';
  for (const [id, token] of [
    ['c-clinician', CLINICIAN_TOKEN],
    ['c-records', RECORDS_TOKEN],
  ] as const) {
    const created = await store.createCaller({
      caller: {
        id,
        namespace: NAMESPACE,
        name: `Invented ${id}`,
        accessLabels: [],
        canApprove: false,
        createdAt: deps.now(),
        revokedAt: null,
      },
      token: {
        id: `t-${id}`,
        callerId: id,
        namespace: NAMESPACE,
        digest: await digestToken(token),
        createdAt: deps.now(),
        revokedAt: null,
      },
    });
    if (!created.ok) throw new Error(created.error.message);
  }
  const app = createApi({ ...deps, log: () => {} });
  const send = (token: string, rest: string, body?: unknown) =>
    app.request(`/n/${encodeURIComponent(NAMESPACE)}/${rest}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  const recallBy = async (token: string, question: string) =>
    RecallOutputSchema.parse(
      await (await send(token, `recall?question=${encodeURIComponent(question)}`)).json(),
    ).facts;
  return { deps, store, send, recallBy, allergy: factOf('AllergyIntolerance/invented-ai-1') };
}

describe.each(STORES)(
  'a disputed fact and a duplicate record of one invented patient, on %s',
  (_name, openStore) => {
    it('gives every reader of the disputed fact its request, denial, statement and rebuttal, and the read log holds the read', async () => {
      const clinic = await createClinic(openStore);
      const annotations = `facts/${encodeURIComponent(clinic.allergy)}/annotations`;

      const statuses = [];
      for (const [kind, text] of [
        ['amendment_request', 'The patient asks to remove the penicillin allergy.'],
        ['amendment_denial', 'Denied: a reaction was recorded in 2020.'],
        ['statement_of_disagreement', 'The patient states they have never reacted to penicillin.'],
        ['rebuttal', 'The 2020 reaction was observed by the invented ward.'],
      ] as const) {
        statuses.push((await clinic.send(RECORDS_TOKEN, annotations, { kind, text })).status);
      }
      const recalled = await clinic.recallBy(CLINICIAN_TOKEN, 'penicillin');
      const allergy = recalled.find((found) => found.fact_id === clinic.allergy);
      const records = await clinic.store.listReadRecords({
        namespace: NAMESPACE,
        callerId: 'c-clinician',
        factId: clinic.allergy,
        readFrom: null,
        readUntil: null,
        limit: 10,
      });

      expect(statuses).toEqual([201, 201, 201, 201]);
      expect(allergy?.annotations.map((annotation) => annotation.kind)).toEqual([
        'amendment_request',
        'amendment_denial',
        'statement_of_disagreement',
        'rebuttal',
      ]);
      expect(allergy?.annotations[2]?.text).toBe('The patient states they have never reacted to penicillin.');
      expect(records.ok && records.value.map(({ kind, outcome }) => [kind, outcome])).toEqual([
        ['recall', 'ok'],
      ]);
    });

    it('names in a fact history the caller each change was made for, and none for the import a person ran', async () => {
      const clinic = await createClinic(openStore);
      const annotations = `facts/${encodeURIComponent(clinic.allergy)}/annotations`;
      const requested = await clinic.send(RECORDS_TOKEN, annotations, {
        kind: 'amendment_request',
        text: 'The patient asks to remove the penicillin allergy.',
      });
      const denied = await clinic.send(CLINICIAN_TOKEN, annotations, {
        kind: 'amendment_denial',
        text: 'Denied: a reaction was recorded in 2020.',
      });
      const recorded = await clinic.send(CLINICIAN_TOKEN, 'facts', {
        fact: {
          subject: { type: 'patient', name: 'Patient/invented-a' },
          predicate: 'takes',
          object: { value: 'metformin' },
          statement: 'Invented Patient A takes metformin.',
        },
        source: { kind: 'agent_note' },
      });
      const recordedId = z.object({ fact: z.object({ fact_id: z.string() }) }).parse(await recorded.json())
        .fact.fact_id;
      const changesOf = async (factId: string) =>
        FactHistoryOutputSchema.parse(
          await (await clinic.send(CLINICIAN_TOKEN, `facts/${encodeURIComponent(factId)}/history`)).json(),
        ).entries.flatMap((entry) => entry.changes.map((change) => [change.action, change.caller_id]));

      const allergyChanges = await changesOf(clinic.allergy);
      const recordedChanges = await changesOf(recordedId);

      expect([requested.status, denied.status, recorded.status]).toEqual([201, 201, 201]);
      expect(allergyChanges).toEqual([
        ['fact.recorded', null],
        ['fact.annotated', 'c-records'],
        ['fact.annotated', 'c-clinician'],
      ]);
      expect(recordedChanges).toEqual([['fact.recorded', 'c-clinician']]);
    });

    it('keeps the duplicate record apart until a person approves the merge, and then reads both facts under one patient', async () => {
      const clinic = await createClinic(openStore);
      const patients = async () =>
        [
          ...new Set(
            (await clinic.recallBy(CLINICIAN_TOKEN, 'Invented Patient A')).map((found) => found.subject.name),
          ),
        ].sort();
      const entities = await clinic.store.findEntities({
        namespace: NAMESPACE,
        name: 'Patient/invented-a',
        type: 'patient',
      });
      const duplicates = await clinic.store.findEntities({
        namespace: NAMESPACE,
        name: 'Patient/Invented_A',
        type: 'patient',
      });
      const into = entities.ok ? (entities.value[0]?.id ?? '') : '';
      const from = duplicates.ok ? (duplicates.value[0]?.id ?? '') : '';
      // The duplicate job proposes this under human_approval (FL-117); the API may not import it.
      const proposed = await proposeEntityMerge(clinic.deps, {
        namespace: NAMESPACE,
        trigger: 'maintenance',
        reasonCode: 'same_entity',
        fromEntityId: from,
        intoEntityId: into,
      });

      const beforeApproval = await patients();
      const approved = await approveEntityMergeProposal(clinic.deps, {
        namespace: NAMESPACE,
        proposalId: proposed.ok ? proposed.value.proposalId : '',
        trigger: 'person',
      });
      const afterApproval = await patients();

      expect(proposed.ok).toBe(true);
      expect(beforeApproval).toEqual(['Patient/Invented_A', 'Patient/invented-a']);
      expect(approved.ok).toBe(true);
      expect(afterApproval).toEqual(['Patient/invented-a']);
    });
  },
);
