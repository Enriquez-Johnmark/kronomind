// FL-139, ADR 0042: two invented organisations on one deployment, one namespace each, and a second
// clinician's approval through the HTTP API, on the SQLite store and, when
// KRONOMIND_TEST_POSTGRES_URL names a database, on Postgres. Every organisation, clinician,
// patient and record below is invented; Kronomind is not ready for patient data.
import { healthcareDomain, importFhirResources } from '@kronomind/adapters';
import {
  createFakeEmbedder,
  createTestDeps,
  digestToken,
  type MemoryStore,
  type OperationDeps,
  proposeEntityMerge,
} from '@kronomind/core';
import { dropPostgresSchema, openPostgresMemoryStore, openSqliteMemoryStore } from '@kronomind/storage';
import { FactHistoryOutputSchema } from '@kronomind/transport-json';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createApi } from './create-api.ts';

const CLINIC_A = 'clinic-a:invented';
const CLINIC_B = 'clinic-b:invented';
const TOKENS = {
  firstClinician: `kmt_${'F'.repeat(43)}`,
  secondClinician: `kmt_${'S'.repeat(43)}`,
  clerk: `kmt_${'C'.repeat(43)}`,
  otherClinic: `kmt_${'B'.repeat(43)}`,
} as const;
type Who = keyof typeof TOKENS;

/** The callers: three of clinic A, two of them approvers, and one approver of clinic B. */
const CALLERS: readonly (readonly [Who, string, string, boolean])[] = [
  ['firstClinician', 'c-first', CLINIC_A, true],
  ['secondClinician', 'c-second', CLINIC_A, true],
  ['clerk', 'c-clerk', CLINIC_A, false],
  ['otherClinic', 'c-clinic-b', CLINIC_B, true],
];

const PENICILLIN = {
  resourceType: 'AllergyIntolerance',
  id: 'invented-ai-1',
  meta: { versionId: '1' },
  clinicalStatus: { coding: [{ code: 'active' }] },
  verificationStatus: { coding: [{ code: 'confirmed' }] },
  code: { text: 'penicillin' },
  patient: { reference: 'Patient/invented-a', display: 'Invented Patient A' },
  onsetDateTime: '2020-04-01',
};
/** The same patient, written by another invented system in another form of the reference. */
const ATORVASTATIN = {
  resourceType: 'MedicationStatement',
  id: 'invented-ms-1',
  status: 'active',
  medicationCodeableConcept: { text: 'atorvastatin' },
  subject: { reference: 'Patient/Invented_A', display: 'Invented Patient A' },
  effectivePeriod: { start: '2026-01-10' },
};
const ENTERED_IN_ERROR = {
  ...PENICILLIN,
  meta: { versionId: '2' },
  verificationStatus: { coding: [{ code: 'entered-in-error' }] },
};

const embedder = createFakeEmbedder();
const POSTGRES_TEST_URL = process.env.KRONOMIND_TEST_POSTGRES_URL || null;
const SCHEMA = `api_orgs_${process.pid}`;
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

/** Imports invented records into clinic A, for no caller or for one, as a person runs it. */
async function importInto(deps: OperationDeps, document: readonly unknown[]) {
  const imported = await importFhirResources(deps, { namespace: CLINIC_A, document, trigger: 'person' });
  if (!imported.ok) throw new Error(imported.error.message);
  return imported.value;
}

/**
 * Both clinics on one store and one app. In clinic A, the first clinician's import marks the
 * invented allergy entered in error, which under human_approval waits as a proposal, and a merge
 * of the patient's two references waits as a merge proposal, made with the trigger `maintenance`
 * as the duplicate job makes it; no route makes either.
 */
async function createDeployment(openStore: () => Promise<MemoryStore>) {
  const store = await openStore();
  opened.push(store);
  const deps = createTestDeps({ now: '2026-06-01', domain: healthcareDomain, store });
  for (const [who, id, namespace, canApprove] of CALLERS) {
    const created = await store.createCaller({
      caller: {
        id,
        namespace,
        name: `Invented ${who}`,
        accessLabels: [],
        canApprove,
        createdAt: deps.now(),
        revokedAt: null,
      },
      token: {
        id: `t-${id}`,
        callerId: id,
        namespace,
        digest: await digestToken(TOKENS[who]),
        createdAt: deps.now(),
        revokedAt: null,
      },
    });
    if (!created.ok) throw new Error(created.error.message);
  }
  const first = await importInto(deps, [PENICILLIN, ATORVASTATIN]);
  const allergyFactId = first.entries.find((entry) => entry.resource === 'AllergyIntolerance/invented-ai-1')
    ?.factIds[0];
  const firstClinician = await store.findCallerByTokenDigest({
    namespace: CLINIC_A,
    digest: await digestToken(TOKENS.firstClinician),
  });
  if (!firstClinician.ok || firstClinician.value === null) throw new Error('The first clinician is missing.');
  await importInto({ ...deps, caller: firstClinician.value }, [ENTERED_IN_ERROR]);
  const pending = await store.listPendingProposals({ namespace: CLINIC_A, access: null });
  const proposalId = pending.ok ? pending.value[0]?.proposal.id : undefined;
  const entityOf = async (name: string) => {
    const found = await store.findEntities({ namespace: CLINIC_A, name, type: 'patient' });
    return found.ok ? (found.value[0]?.id ?? '') : '';
  };
  const merge = await proposeEntityMerge(deps, {
    namespace: CLINIC_A,
    trigger: 'maintenance',
    reasonCode: 'same_entity',
    fromEntityId: await entityOf('Patient/Invented_A'),
    intoEntityId: await entityOf('Patient/invented-a'),
  });
  if (allergyFactId === undefined || proposalId === undefined || !merge.ok) {
    throw new Error('The invented records did not make the proposals.');
  }
  const app = createApi({ ...deps, embedder, log: () => {} });
  const send = (who: Who, method: 'GET' | 'POST', rest: string, body?: unknown) =>
    app.request(`/n/${encodeURIComponent(CLINIC_A)}/${rest}`, {
      method,
      headers: {
        authorization: `Bearer ${TOKENS[who]}`,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  return { store, send, allergyFactId, proposalId, mergeProposalId: merge.value.proposalId };
}

describe.each(STORES)('two invented organisations on one deployment, on %s', (_name, openStore) => {
  it('answers a caller of the other organisation with 401 on every route of this one', async () => {
    const { send, allergyFactId, proposalId, mergeProposalId } = await createDeployment(openStore);
    const fact = encodeURIComponent(allergyFactId);

    const statuses = [
      (await send('otherClinic', 'GET', 'recall?question=penicillin')).status,
      (
        await send('otherClinic', 'POST', 'facts', {
          fact: {
            subject: { type: 'patient', name: 'Patient/invented-a' },
            predicate: 'takes',
            object: { value: 'metformin' },
            statement: 'Invented Patient A takes metformin.',
          },
          source: { kind: 'agent_note' },
        })
      ).status,
      (await send('otherClinic', 'GET', `facts/${fact}/history`)).status,
      (
        await send('otherClinic', 'POST', `facts/${fact}/annotations`, {
          kind: 'amendment_request',
          text: 'x',
        })
      ).status,
      (await send('otherClinic', 'GET', 'proposals')).status,
      (await send('otherClinic', 'POST', `proposals/${proposalId}/approve`)).status,
      (await send('otherClinic', 'POST', `proposals/${proposalId}/reject`)).status,
      (await send('otherClinic', 'GET', 'merge-proposals')).status,
      (await send('otherClinic', 'POST', `merge-proposals/${mergeProposalId}/approve`)).status,
      (await send('otherClinic', 'POST', `merge-proposals/${mergeProposalId}/reject`)).status,
    ];

    expect(statuses).toEqual(Array(10).fill(401));
  });

  it.each(['clerk', 'firstClinician'] as const)(
    'refuses the %s with 403, since only another approver decides',
    async (who) => {
      const { send, proposalId } = await createDeployment(openStore);

      const response = await send(who, 'POST', `proposals/${proposalId}/approve`);

      expect(response.status).toBe(403);
    },
  );

  it('lets the second clinician approve, and names that clinician in the fact history', async () => {
    const { send, allergyFactId, proposalId } = await createDeployment(openStore);

    const approved = await send('secondClinician', 'POST', `proposals/${proposalId}/approve`);
    const history = FactHistoryOutputSchema.parse(
      await (
        await send('secondClinician', 'GET', `facts/${encodeURIComponent(allergyFactId)}/history`)
      ).json(),
    );

    expect(approved.status).toBe(200);
    expect(history.entries[0]?.changes.map((change) => [change.action, change.caller_id])).toEqual([
      ['fact.recorded', null],
      ['fact.invalidated', 'c-second'],
    ]);
  });

  it('names the proposing clinician on the proposal and the approving one on the decision', async () => {
    const { store, send, proposalId } = await createDeployment(openStore);
    await send('secondClinician', 'POST', `proposals/${proposalId}/approve`);

    const entries = await store.listAuditEntries({
      namespace: CLINIC_A,
      targetKind: 'proposal',
      targetId: proposalId,
    });

    expect(entries.ok && entries.value.map((entry) => [entry.action, entry.callerId])).toEqual([
      ['proposal.recorded', 'c-first'],
      ['proposal.approved', 'c-second'],
    ]);
  });

  it('lists the merge proposal to the clerk', async () => {
    const { send, mergeProposalId } = await createDeployment(openStore);

    const listed = z
      .object({ merge_proposals: z.array(z.object({ proposal_id: z.string() })) })
      .parse(await (await send('clerk', 'GET', 'merge-proposals')).json());

    expect(listed.merge_proposals.map((proposal) => proposal.proposal_id)).toEqual([mergeProposalId]);
  });

  it('lets the second clinician approve the merge', async () => {
    const { send, mergeProposalId } = await createDeployment(openStore);

    const approved = await send('secondClinician', 'POST', `merge-proposals/${mergeProposalId}/approve`);

    expect(approved.status).toBe(200);
  });
});
