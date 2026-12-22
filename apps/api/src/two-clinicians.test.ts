// FL-110: the three safeguards of EPIC-15 together, through the HTTP API, on invented records.
// Every patient, clinician, record and label below is invented. No record of a real person is used.
import {
  createFakeEmbedder,
  createInMemoryStore,
  createTestDeps,
  digestToken,
  type FactId,
  type MemoryStore,
} from '@kronomind/core';
import { openSqliteMemoryStore } from '@kronomind/storage';
import { healthcareDomain, importFhirResources } from '@kronomind/adapters';
import { RecallOutputSchema } from '@kronomind/transport-json';
import { afterEach, describe, expect, it } from 'vitest';
import { createApi } from './create-api.ts';

const NAMESPACE = 'patients:invented';
const PATIENT = { reference: 'Patient/invented-a', display: 'Invented Patient A' };
// An invented code system whose codes are the access labels of this deployment.
const WARD_SYSTEM = 'http://example.org/fhir/CodeSystem/invented-ward';
const CARDIOLOGY_TOKEN = `kmt_${'C'.repeat(43)}`;
const PSYCHIATRY_TOKEN = `kmt_${'P'.repeat(43)}`;

/** Three invented records: one of cardiology, one of psychiatry, and one with no ward label. */
const RECORDS = [
  {
    resourceType: 'MedicationStatement',
    id: 'invented-ms-1',
    meta: { security: [{ system: WARD_SYSTEM, code: 'ward:cardiology' }] },
    status: 'active',
    medicationCodeableConcept: { text: 'atorvastatin' },
    subject: PATIENT,
    effectivePeriod: { start: '2026-01-10' },
  },
  {
    resourceType: 'Condition',
    id: 'invented-c-1',
    meta: { security: [{ system: WARD_SYSTEM, code: 'ward:psychiatry' }] },
    clinicalStatus: { coding: [{ code: 'active' }] },
    verificationStatus: { coding: [{ code: 'confirmed' }] },
    code: { text: 'major depressive disorder' },
    subject: PATIENT,
    onsetDateTime: '2025-09-01',
  },
  {
    resourceType: 'AllergyIntolerance',
    id: 'invented-ai-1',
    clinicalStatus: { coding: [{ code: 'active' }] },
    verificationStatus: { coding: [{ code: 'confirmed' }] },
    code: { text: 'penicillin' },
    patient: PATIENT,
    onsetDateTime: '2025-11-02',
  },
];

/** The two stores every rule of EPIC-15 must hold in (EPIC-12): the in-memory store and SQLite. */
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

/** Imports the invented records with their ward access labels, and makes the two invented clinicians. */
async function createClinic(openStore: () => MemoryStore) {
  const store = openStore();
  opened.push(store);
  const deps = createTestDeps({ now: '2026-06-01', domain: healthcareDomain, store });
  const imported = await importFhirResources(deps, {
    namespace: NAMESPACE,
    document: {
      resourceType: 'Bundle',
      type: 'collection',
      entry: RECORDS.map((resource) => ({ resource })),
    },
    trigger: 'person',
    labelSystem: WARD_SYSTEM,
  });
  if (!imported.ok) throw new Error(imported.error.message);
  const factOf = (resource: string): FactId => {
    const entry = imported.value.entries.find((found) => found.resource === resource);
    const [factId] = entry?.factIds ?? [];
    if (factId === undefined) throw new Error(`${resource} recorded no fact.`);
    return factId;
  };
  for (const [id, label, token] of [
    ['c-cardiology', 'ward:cardiology', CARDIOLOGY_TOKEN],
    ['c-psychiatry', 'ward:psychiatry', PSYCHIATRY_TOKEN],
  ] as const) {
    const created = await deps.store.createCaller({
      caller: {
        id,
        namespace: NAMESPACE,
        name: `Invented clinician of ${label}`,
        accessLabels: [label],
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
  const send = (token: string, rest: string) =>
    app.request(`/n/${encodeURIComponent(NAMESPACE)}/${rest}`, {
      headers: { authorization: `Bearer ${token}` },
    });
  return {
    store: deps.store,
    send,
    facts: {
      atorvastatin: factOf('MedicationStatement/invented-ms-1'),
      depression: factOf('Condition/invented-c-1'),
      penicillin: factOf('AllergyIntolerance/invented-ai-1'),
    },
  };
}

describe.each(STORES)(
  'two invented clinicians reading one invented patient through the API, on %s',
  (_name, openStore) => {
    it('shows each clinician only what their ward access label allows, and the read log names both', async () => {
      const clinic = await createClinic(openStore);
      const recalledBy = async (token: string) =>
        RecallOutputSchema.parse(
          await (await clinic.send(token, 'recall?question=Invented%20Patient%20A')).json(),
        )
          .facts.map((found) => found.fact_id)
          .sort();

      const cardiology = await recalledBy(CARDIOLOGY_TOKEN);
      const psychiatry = await recalledBy(PSYCHIATRY_TOKEN);
      const depressionByCardiology = await clinic.send(
        CARDIOLOGY_TOKEN,
        `facts/${encodeURIComponent(clinic.facts.depression)}/history`,
      );
      const records = await clinic.store.listReadRecords({
        namespace: NAMESPACE,
        callerId: null,
        factId: null,
        readFrom: null,
        readUntil: null,
        limit: 10,
      });

      expect(cardiology).toEqual([clinic.facts.atorvastatin, clinic.facts.penicillin].sort());
      expect(psychiatry).toEqual([clinic.facts.depression, clinic.facts.penicillin].sort());
      expect(depressionByCardiology.status).toBe(404);
      expect(
        records.ok &&
          records.value
            .map(({ callerId, kind, outcome, factIds }) => ({
              callerId,
              kind,
              outcome,
              factIds: [...factIds].sort(),
            }))
            .reverse(),
      ).toEqual([
        { callerId: 'c-cardiology', kind: 'recall', outcome: 'ok', factIds: cardiology },
        { callerId: 'c-psychiatry', kind: 'recall', outcome: 'ok', factIds: psychiatry },
        { callerId: 'c-cardiology', kind: 'fact_history', outcome: 'not_found', factIds: [] },
      ]);
    });
  },
);
