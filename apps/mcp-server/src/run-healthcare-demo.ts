import { join } from 'node:path';
import { healthcareDomain, importFhirResources } from '@kronomind/adapters';
import {
  approveEntityMergeProposal,
  approveProposedChange,
  type Caller,
  createFakeEmbedder,
  digestToken,
  type FactId,
  type FactWithSources,
  type MemoryStore,
  type OperationDeps,
  parseDateInput,
  type Timestamp,
} from '@kronomind/core';
import { annotateFact, getFactHistory, recall } from '@kronomind/graph-rag';
import { findDuplicateEntities, NAME_STAGE } from '@kronomind/maintenance';
import { openSqliteMemoryStore } from '@kronomind/storage';
import {
  DEMO_DECISION_DAY,
  DEMO_IMPORTS,
  DEMO_ANNOTATIONS,
  DEMO_NOW,
  DEMO_RIGHTS_RECORDS,
  DEMO_WARD_RECORDS,
  DEMO_WARD_SYSTEM,
} from './healthcare-demo-records.ts';

export type HealthcareDemoDeps = {
  /** A new, empty directory for the demo's own database file. Nothing outside it is touched. */
  readonly directory: string;
  /** Writes one line of the demo. */
  readonly write: (line: string) => void;
};

const NAMESPACE = 'demo:invented';
const MARKER =
  'INVENTED DATA. Every record in this demo is invented; Kronomind is not ready for patient data.';
const READ_LIMIT = 100;

function at(date: string): Timestamp {
  const parsed = parseDateInput(date);
  if (!parsed.ok) throw new Error(parsed.error.message);
  return parsed.value;
}

/** A timestamp as a day when it starts one, else in full. */
function showTime(time: Timestamp | null, absent: string): string {
  if (time === null) return absent;
  return time.endsWith('T00:00:00.000Z') ? time.slice(0, 10) : time;
}

/** One fact for a person: the statement, when it was true, and where it came from. */
function describeFact(found: FactWithSources): string {
  const { fact } = found;
  const valid = `true from ${showTime(fact.validFrom, 'an unknown start')} ${fact.validTo === null ? 'with no end known' : `until ${showTime(fact.validTo, '')}, not included`}`;
  const sources = found.sources.map((source) =>
    `${source.kind} ${source.locator ?? ''}${source.version === null ? '' : ` v${source.version}`}`.trim(),
  );
  return `  - ${fact.statement} (${valid}; from ${sources.join(', ')})`;
}

/** A question: when it asks about, as of when, and optionally one predicate only. */
type Question = { readonly validAt: string; readonly knownAt: string; readonly predicate?: string };

/**
 * The facts a question returns, sorted by statement. The link from a measurement series to its
 * patient is left out: it says where results belong, not something a reader asks about.
 */
async function listAt(store: MemoryStore, question: Question): Promise<readonly FactWithSources[]> {
  const listed = await store.listFacts({
    namespace: NAMESPACE,
    subjectEntityId: null,
    predicate: question.predicate ?? null,
    touchingEntityIds: null,
    supersededByFactId: null,
    time: { validAt: at(question.validAt), knownAt: at(question.knownAt) },
    limit: READ_LIMIT,
    access: null,
  });
  if (!listed.ok) throw new Error(listed.error.message);
  return listed.value
    .filter((found) => found.fact.predicate !== 'measurement_of')
    .sort((first, second) => first.fact.statement.localeCompare(second.fact.statement));
}

async function ask(deps: HealthcareDemoDeps, store: MemoryStore, heading: string, question: Question) {
  deps.write('');
  deps.write(heading);
  const facts = await listAt(store, question);
  if (facts.length === 0) deps.write('  - nothing');
  for (const found of facts) deps.write(describeFact(found));
}

/**
 * Runs the healthcare demo (FL-094) on invented records: imports a short story of one invented
 * patient into a new database file, shows what waits for a clinician, approves it as a person,
 * and answers four questions: what is true now, what was true on a date, what was believed on
 * a date, and how a fact changed. It reads no configuration, opens no other database, and
 * makes no network call: the embedder is the fake one, because the demo reads by structure.
 * Returns the exit code.
 */
const WARDS_NAMESPACE = 'demo:invented-wards';

/** Stores an invented clinician of the wards namespace with one ward label. No token is printed or kept. */
async function createClinician(store: MemoryStore, ward: string): Promise<Caller> {
  const id = `demo-clinician-${ward}`;
  const caller: Caller = {
    id,
    namespace: WARDS_NAMESPACE,
    name: `Invented ${ward} clinician`,
    accessLabels: [`ward:${ward}`],
    canApprove: false,
    createdAt: at(DEMO_NOW),
    revokedAt: null,
  };
  const created = await store.createCaller({
    caller,
    token: {
      id: `${id}-token`,
      callerId: id,
      namespace: WARDS_NAMESPACE,
      digest: await digestToken(id),
      createdAt: at(DEMO_NOW),
      revokedAt: null,
    },
  });
  if (!created.ok) throw new Error(created.error.message);
  return caller;
}

/**
 * Section 6 (FL-110): the safeguards of EPIC-15 on a second invented patient, whose records carry
 * ward labels in meta.security. Each clinician reads only its ward and the open records, and the
 * read log names both. The demo runs the use cases with a caller, as the HTTP API does.
 */
async function showTwoClinicians(
  deps: HealthcareDemoDeps,
  store: MemoryStore,
  on: (date: string) => OperationDeps,
): Promise<void> {
  deps.write('');
  deps.write('6. What does each of two invented clinicians see of Invented Patient B, by ward?');
  const imported = await importFhirResources(on(DEMO_NOW), {
    namespace: WARDS_NAMESPACE,
    document: DEMO_WARD_RECORDS,
    trigger: 'person',
    labelSystem: DEMO_WARD_SYSTEM,
  });
  if (!imported.ok) throw new Error(imported.error.message);
  for (const ward of ['cardiology', 'psychiatry']) {
    const caller = await createClinician(store, ward);
    const recalled = await recall(
      { ...on(DEMO_NOW), caller },
      { namespace: WARDS_NAMESPACE, question: 'Invented Patient B', validAt: null, knownAt: null, limit: 10 },
    );
    if (!recalled.ok) throw new Error(recalled.error.message);
    deps.write(`  The ${ward} clinician, with the label ward:${ward}, sees:`);
    const statements = recalled.value.facts.map((found) => found.fact.statement).sort();
    for (const statement of statements) deps.write(`    - ${statement}`);
  }
  const records = await store.listReadRecords({
    namespace: WARDS_NAMESPACE,
    callerId: null,
    factId: null,
    readFrom: null,
    readUntil: null,
    limit: 10,
  });
  if (!records.ok) throw new Error(records.error.message);
  deps.write('  The read log, newest first: when, who, what, how it ended, and how many facts.');
  for (const record of records.value) {
    deps.write(
      `    ${[record.readAt, record.callerId ?? '-', record.kind, record.outcome].join('\t')}\t${record.factIds.length} facts`,
    );
  }
}

const RIGHTS_NAMESPACE = 'demo:invented-rights';

/** The facts of the rights namespace, by subject then statement, each as "subject: statement". */
async function writeRightsFacts(deps: HealthcareDemoDeps, store: MemoryStore): Promise<void> {
  const listed = await store.listFacts({
    namespace: RIGHTS_NAMESPACE,
    subjectEntityId: null,
    predicate: null,
    touchingEntityIds: null,
    supersededByFactId: null,
    time: { validAt: at(DEMO_NOW), knownAt: at(DEMO_NOW) },
    limit: READ_LIMIT,
    access: null,
  });
  if (!listed.ok) throw new Error(listed.error.message);
  const lines = listed.value.map((found) => `${found.subject.name}: ${found.fact.statement}`).sort();
  for (const line of lines) deps.write(`    - ${line}`);
}

/**
 * Section 7 (FL-118): a disputed fact keeps the patient's request, its denial, the statement of
 * disagreement and the rebuttal, and every read of it returns them (ADR 0036); a duplicate record
 * of the patient waits for a person before it is merged (ADR 0037).
 */
async function showPatientRights(
  deps: HealthcareDemoDeps,
  store: MemoryStore,
  on: (date: string) => OperationDeps,
): Promise<void> {
  deps.write('');
  deps.write(
    '7. What does memory keep when Invented Patient C disputes an allergy, and has a duplicate record?',
  );
  const imported = await importFhirResources(on(DEMO_NOW), {
    namespace: RIGHTS_NAMESPACE,
    document: DEMO_RIGHTS_RECORDS,
    trigger: 'person',
  });
  if (!imported.ok) throw new Error(imported.error.message);
  const allergy = imported.value.entries.find(
    (entry) => entry.resource === 'AllergyIntolerance/invented-ai-c1',
  );
  const allergyId = allergy?.factIds[0];
  if (allergyId === undefined) throw new Error('The allergy was not recorded.');
  for (const [kind, text] of DEMO_ANNOTATIONS) {
    const annotated = await annotateFact(on(DEMO_NOW), {
      namespace: RIGHTS_NAMESPACE,
      trigger: 'person',
      factId: allergyId,
      kind,
      text,
    });
    if (!annotated.ok) throw new Error(annotated.error.message);
  }
  const found = await store.getFact({ namespace: RIGHTS_NAMESPACE, factId: allergyId, access: null });
  if (!found.ok || found.value === null) throw new Error('The allergy cannot be read.');
  deps.write(`  ${found.value.fact.statement} The fact is unchanged, and every read of it returns:`);
  for (const { annotation, source } of found.value.annotations)
    deps.write(`    - ${annotation.kind}: ${source.content ?? ''}`);

  const job = await findDuplicateEntities(
    { ...on(DEMO_NOW), stages: [NAME_STAGE] },
    { namespace: RIGHTS_NAMESPACE },
  );
  if (!job.ok) throw new Error(job.error.message);
  const proposals = await store.listEntityMergeProposals({ namespace: RIGHTS_NAMESPACE });
  if (!proposals.ok) throw new Error(proposals.error.message);
  deps.write('  The duplicate job, under human approval, merges nothing; it proposes:');
  const names = new Map<string, string>();
  const entities = await store.listEntities({
    namespace: RIGHTS_NAMESPACE,
    afterEntityId: null,
    limit: READ_LIMIT,
  });
  if (!entities.ok) throw new Error(entities.error.message);
  for (const entity of entities.value) names.set(entity.id, entity.name);
  for (const proposal of proposals.value) {
    deps.write(
      `    - merge proposed: ${names.get(proposal.fromEntityId)} into ${names.get(proposal.intoEntityId)}`,
    );
  }
  deps.write('  Until then, memory reads two patients:');
  await writeRightsFacts(deps, store);
  for (const proposal of proposals.value) {
    const approved = await approveEntityMergeProposal(on(DEMO_NOW), {
      namespace: RIGHTS_NAMESPACE,
      proposalId: proposal.id,
      trigger: 'person',
    });
    if (!approved.ok) throw new Error(approved.error.message);
  }
  deps.write('  Approved by a person; memory now reads one patient, and the merge can be undone:');
  await writeRightsFacts(deps, store);
}

export async function runHealthcareDemo(deps: HealthcareDemoDeps): Promise<number> {
  const embedder = createFakeEmbedder();
  const opened = openSqliteMemoryStore({
    path: join(deps.directory, 'demo.db'),
    embeddingModel: embedder.model,
    embeddingDimensions: embedder.dimensions,
  });
  if (!opened.ok) {
    deps.write(`${opened.error.code}: ${opened.error.message}`);
    return 1;
  }
  const store = opened.value;
  let count = 0;
  const on = (date: string): OperationDeps => ({
    store,
    embedder,
    domain: healthcareDomain,
    now: () => at(date),
    newId: () => {
      count += 1;
      return `demo-${count}`;
    },
    caller: null,
  });
  try {
    deps.write(MARKER);
    deps.write('');
    deps.write('What happened, as FHIR R4 records imported by fixed rules, with no LLM:');
    for (const step of DEMO_IMPORTS) {
      const imported = await importFhirResources(on(step.at), {
        namespace: NAMESPACE,
        document: step.records,
        trigger: 'person',
      });
      if (!imported.ok) throw new Error(imported.error.message);
      deps.write(`  ${step.at}  ${step.title}`);
      for (const entry of imported.value.entries)
        deps.write(`             ${entry.resource}: ${entry.outcome}`);
    }

    deps.write('');
    deps.write(
      `1. What waits for a clinician on ${DEMO_DECISION_DAY}, and what changes when it is approved?`,
    );
    const pending = await store.listPendingProposals({ namespace: NAMESPACE, access: null });
    if (!pending.ok) throw new Error(pending.error.message);
    const changedFactIds: FactId[] = [];
    for (const { proposal, storedFact } of pending.value) {
      deps.write(`  - proposed ${proposal.supersession.kind}: ${storedFact.fact.statement}`);
      const approved = await approveProposedChange(on(DEMO_DECISION_DAY), {
        namespace: NAMESPACE,
        proposalId: proposal.id,
        trigger: 'person',
      });
      if (!approved.ok) throw new Error(approved.error.message);
      deps.write('    approved by a person; until then, memory was unchanged.');
      changedFactIds.push(approved.value.changedFactId);
    }

    await ask(deps, store, `2. What is true now (${DEMO_NOW})?`, { validAt: DEMO_NOW, knownAt: DEMO_NOW });
    await ask(deps, store, '3. What was true on 2026-03-15, as known now?', {
      validAt: '2026-03-15',
      knownAt: DEMO_NOW,
    });
    await ask(deps, store, '4. What did memory believe on 2026-04-01, before the error was found?', {
      validAt: '2026-04-01',
      knownAt: '2026-04-01',
    });
    await ask(
      deps,
      store,
      '5. What was the HbA1c of 2026-01-10, as believed on 2026-02-01, before the laboratory corrected it?',
      { validAt: '2026-01-10', knownAt: '2026-02-01', predicate: 'measured_as' },
    );
    await ask(deps, store, '   And as known now?', {
      validAt: '2026-01-10',
      knownAt: DEMO_NOW,
      predicate: 'measured_as',
    });

    deps.write('');
    deps.write('How each changed fact got there: nothing was deleted.');
    for (const factId of changedFactIds) {
      const history = await getFactHistory(on(DEMO_NOW), { namespace: NAMESPACE, factId });
      if (!history.ok) throw new Error(history.error.message);
      for (const entry of history.value.entries) {
        const believed = `believed from ${showTime(entry.fact.createdAt, '')}${entry.fact.invalidatedAt === null ? '' : ` until ${showTime(entry.fact.invalidatedAt, '')}`}`;
        const actions = entry.auditEntries.map((audit) => `${audit.operation} ${audit.action}`).join(', ');
        deps.write(`${describeFact(entry)}`);
        deps.write(`      ${believed}; ${actions}`);
      }
    }
    await showTwoClinicians(deps, store, on);
    await showPatientRights(deps, store, on);

    deps.write('');
    deps.write(MARKER);
    return 0;
  } finally {
    await store.close();
  }
}
