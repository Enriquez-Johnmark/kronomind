// The scenario runner of FL-039: one timeline scenario through the use cases, on a new SQLite
// database, with the clock fixed at each step, counting identifiers, the fake embedder and a
// given LLM client. Memory is then read directly, never through recall, and each expectation
// is checked. The metrics over a set of results are in scenario-metrics.ts.

import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import {
  approveProposedChange,
  type ConflictJudge,
  createFakeEmbedder,
  createTestCaller,
  type Domain,
  type Entity,
  err,
  type FactWithSources,
  type LlmClient,
  type MemoryStore,
  normaliseEntityName,
  ok,
  parseDateInput,
  purgeContent,
  purgeEntity,
  type Result,
  rejectProposedChange,
  type Source,
  type TimeFilter,
  type Timestamp,
  toTimestamp,
} from '@kronomind/core';
import { importFhirResources } from '@kronomind/adapters';
import {
  changeFact,
  type FactHistoryEntry,
  getFactHistory,
  giveFeedback,
  listDue,
  remember,
} from '@kronomind/graph-rag';
import { actOnFeedback } from '@kronomind/maintenance';
import type { Scenario } from './scenario.ts';
import { type OpenStore, openSqliteInMemory } from './open-sqlite-in-memory.ts';

const NAMESPACE = 'eval:scenario';

/** The command that records the scenarios' LLM answers, named by the error for a missing recording. */
export const SCENARIO_RECORD_COMMAND = 'pnpm --filter @kronomind/mcp-server run record:scenarios';

/** Where the recordings of one scenario file are: one directory per scenario. */
export function findScenarioRecordingsDirectory(file: string): string {
  return join(import.meta.dirname, 'recordings', 'scenarios', file.replace(/\.yaml$/u, ''));
}

/** The upper bound of each listFacts read. A scenario holds a handful of facts. */
const READ_LIMIT = 1000;

type Ask = Extract<Scenario['expect'][number], { ask: unknown }>;
type History = Extract<Scenario['expect'][number], { history: unknown }>;
type Entities = Extract<Scenario['expect'][number], { entities: unknown }>;
type Pending = Extract<Scenario['expect'][number], { pending: unknown }>;
type Texts = Extract<Scenario['expect'][number], { texts: unknown }>;
type Mentions = Extract<Scenario['expect'][number], { mentions: unknown }>;
type Due = Extract<Scenario['expect'][number], { due: unknown }>;
type Subject = Ask['ask']['subject'];
type SupersededPair = History['superseded'][number];

/** An ask, checked. A current ask has no as_of and no known_at. */
export type AskResult = {
  readonly kind: 'ask';
  readonly entry: Ask;
  readonly current: boolean;
  readonly found: readonly string[];
  readonly foundSources: number | null;
  readonly passed: boolean;
  /** Values returned that the entry says must not be. */
  readonly staleValues: readonly string[];
  /** Values the entry expects for which a fact was recorded and none is live any more. */
  readonly invalidatedValues: readonly string[];
};

export type HistoryResult = {
  readonly kind: 'history';
  readonly entry: History;
  readonly found: readonly SupersededPair[];
  readonly foundRows: number;
  readonly passed: boolean;
  /** Expected pairs whose `from` fact, the first recorded with that value, is still live. */
  readonly missed: readonly SupersededPair[];
};

export type EntitiesResult = {
  readonly kind: 'entities';
  readonly entry: Entities;
  readonly found: number;
  readonly passed: boolean;
};

export type PendingResult = {
  readonly kind: 'pending';
  readonly entry: Pending;
  readonly found: readonly string[];
  readonly passed: boolean;
};

export type TextsResult = {
  readonly kind: 'texts';
  readonly entry: Texts;
  readonly found: number;
  readonly passed: boolean;
};

export type MentionsResult = {
  readonly kind: 'mentions';
  readonly entry: Mentions;
  readonly found: number;
  readonly passed: boolean;
};

export type DueResult = {
  readonly kind: 'due';
  readonly entry: Due;
  readonly found: Pick<Due, 'lists' | 'undated'>;
  readonly passed: boolean;
};

export type ExpectationResult =
  | AskResult
  | HistoryResult
  | EntitiesResult
  | PendingResult
  | TextsResult
  | MentionsResult
  | DueResult;

export type ScenarioResult = {
  readonly name: string;
  /** The first step whose use case failed, or null. */
  readonly stepFailure: { readonly step: number; readonly code: string; readonly message: string } | null;
  readonly expectations: readonly ExpectationResult[];
  readonly passed: boolean;
};

export type ScenarioRunOptions = {
  readonly llm: LlmClient;
  readonly domain: Domain;
  /** The conflict judge `remember` is given (FL-042). Without one, a conflict is skipped. */
  readonly judge?: ConflictJudge;
  /** Wraps the store before use, so that a test can make some of its methods fail. */
  readonly wrapStore?: (store: MemoryStore) => MemoryStore;
  /**
   * Opens a new, empty store for the scenario, for the fake embedder's model (FL-130). A new SQLite
   * database in memory when left out.
   */
  readonly openStore?: OpenStore;
};

type Deps = {
  readonly store: MemoryStore;
  readonly domain: Domain;
  readonly embedder: ReturnType<typeof createFakeEmbedder>;
  readonly llm: LlmClient;
  readonly judge?: ConflictJudge;
  readonly newId: () => string;
  /** FL-160: the scenario's time zone, if it has one. */
  readonly timeZone?: string;
  /** A scenario runs for no caller (FL-108). */
  readonly caller: null;
};

/** A date of a scenario file, already checked by its schema, as a timestamp. */
function toScenarioTime(text: string): Timestamp {
  const parsed = parseDateInput(text);
  if (!parsed.ok) throw new Error(`The date "${text}" passed the scenario schema but cannot be read.`);
  return parsed.value;
}

/** The value a fact relates its subject to: the literal value, or the object entity's name. */
function readFactValue(found: FactWithSources): string {
  if (found.fact.object.kind === 'value') return found.fact.object.value;
  return found.objectEntity?.name ?? found.fact.object.entityId;
}

async function findSubject(deps: Deps, subject: Subject): Promise<Result<Entity | null>> {
  const entities = await deps.store.findEntities({
    namespace: NAMESPACE,
    name: subject.name,
    type: subject.type ?? null,
  });
  if (!entities.ok) return entities;
  return ok(entities.value[0] ?? null);
}

async function listFactsOf(
  deps: Deps,
  subject: Subject,
  predicate: string,
  time: TimeFilter | 'all',
): Promise<Result<readonly FactWithSources[]>> {
  const entity = await findSubject(deps, subject);
  if (!entity.ok) return entity;
  if (entity.value === null) return ok([]);
  return deps.store.listFacts({
    namespace: NAMESPACE,
    subjectEntityId: entity.value.id,
    predicate,
    touchingEntityIds: null,
    supersededByFactId: null,
    time,
    limit: READ_LIMIT,
    access: null,
  });
}

type Decision = Extract<Scenario['steps'][number], { decide_proposal: unknown }>['decide_proposal'];

/** A person approves or rejects the pending proposal on the live fact with the given value. */
async function decideProposal(
  deps: Deps & { readonly now: () => Timestamp },
  decision: Decision,
): Promise<{ code: string; message: string } | null> {
  const subject = await findSubject(deps, decision.subject);
  if (!subject.ok) return subject.error;
  const pending = await deps.store.listPendingProposals({ namespace: NAMESPACE, access: null });
  if (!pending.ok) return pending.error;
  const found = pending.value.find(
    ({ storedFact }) =>
      storedFact.subject.id === subject.value?.id &&
      storedFact.fact.predicate === decision.predicate &&
      normaliseEntityName(readFactValue(storedFact)) === normaliseEntityName(decision.value),
  );
  if (found === undefined) {
    return {
      code: 'not_found',
      message: `No pending proposal on ${decision.predicate} "${decision.value}".`,
    };
  }
  const input = { namespace: NAMESPACE, proposalId: found.proposal.id, trigger: 'person' } as const;
  const caller =
    decision.by_approver === true
      ? await createTestCaller(deps.store, { namespace: NAMESPACE, accessLabels: [], canApprove: true })
      : null;
  const decided =
    decision.decision === 'approve'
      ? await approveProposedChange({ ...deps, caller }, input)
      : await rejectProposedChange({ ...deps, caller }, input);
  return decided.ok ? null : decided.error;
}

/** The fact of a subject and predicate that is current at a moment and has the value named. */
async function findCurrentFact(
  deps: Deps,
  named: { readonly subject: Subject; readonly predicate: string; readonly value: string },
  at: Timestamp,
): Promise<Result<FactWithSources>> {
  const facts = await listFactsOf(deps, named.subject, named.predicate, { validAt: at, knownAt: at });
  if (!facts.ok) return facts;
  const found = facts.value.find(
    (fact) => normaliseEntityName(readFactValue(fact)) === normaliseEntityName(named.value),
  );
  if (found === undefined)
    return err('not_found', `No current fact of ${named.predicate} with the value "${named.value}".`);
  return ok(found);
}

type Purge = Extract<Scenario['steps'][number], { purge: unknown }>['purge'];

/** The sources behind every fact ever recorded, each once. */
async function listSourcesOfFacts(deps: Deps): Promise<Result<readonly Source[]>> {
  const facts = await deps.store.listFacts({
    namespace: NAMESPACE,
    subjectEntityId: null,
    predicate: null,
    touchingEntityIds: null,
    supersededByFactId: null,
    time: 'all',
    limit: READ_LIMIT,
    access: null,
  });
  if (!facts.ok) return facts;
  const byId = new Map(facts.value.flatMap(({ sources }) => sources.map((source) => [source.id, source])));
  return ok([...byId.values()]);
}

/** A person purges the source with the locator named. The source is found through the facts it supports. */
async function purgeByLocator(
  deps: Deps & { readonly now: () => Timestamp },
  purge: Purge,
): Promise<{ code: string; message: string } | null> {
  const sources = await listSourcesOfFacts(deps);
  if (!sources.ok) return sources.error;
  const source = sources.value.find(({ locator }) => locator === purge.locator);
  if (source === undefined)
    return { code: 'not_found', message: `No fact has a source with the locator "${purge.locator}".` };
  const purged = await purgeContent(deps, {
    namespace: NAMESPACE,
    trigger: 'person',
    reasonCode: purge.reason,
    sourceId: source.id,
  });
  return purged.ok ? null : purged.error;
}

type EntityPurge = Extract<Scenario['steps'][number], { purge_entity: unknown }>['purge_entity'];

/** A person purges the entity with the name and type given. */
async function purgeEntityByName(
  deps: Deps & { readonly now: () => Timestamp },
  purge: EntityPurge,
): Promise<{ code: string; message: string } | null> {
  const entity = await findSubject(deps, purge);
  if (!entity.ok) return entity.error;
  if (entity.value === null)
    return { code: 'not_found', message: `No ${purge.type} is named "${purge.name}".` };
  const purged = await purgeEntity(deps, {
    namespace: NAMESPACE,
    trigger: 'person',
    reasonCode: purge.reason,
    entityId: entity.value.id,
    ...(purge.also_named === undefined ? {} : { alsoNamed: purge.also_named }),
  });
  return purged.ok ? null : purged.error;
}

/** An LLM client that keeps everything it is sent, and the texts of a list that none of it holds. */
function keepWhatIsSent(llm: LlmClient) {
  const sent: string[] = [];
  const keeping: LlmClient = {
    generateObject(request) {
      sent.push(request.instructions, request.input);
      return llm.generateObject(request);
    },
  };
  const listUntold = (told: readonly string[]) =>
    told.filter((text) => !sent.some((whole) => whole.includes(text)));
  return { llm: keeping, listUntold };
}

/** Applies one step with the clock at its time. Returns the failure of its use case, if any. */
async function applyStep(
  deps: Deps,
  step: Scenario['steps'][number],
): Promise<{ code: string; message: string } | null> {
  const at = toScenarioTime(step.at);
  const timed = { ...deps, now: () => at };
  if ('remember' in step) {
    const { llm, listUntold } = keepWhatIsSent(deps.llm);
    const remembered = await remember(
      { ...timed, llm },
      {
        namespace: NAMESPACE,
        text: step.remember,
        source: { kind: 'agent_note', locator: step.locator ?? null, version: null },
        trigger: 'agent',
      },
    );
    if (!remembered.ok) return remembered.error;
    const [untold] = listUntold(step.told ?? []);
    return untold === undefined ? null : { code: 'untold', message: `The model was not told: ${untold}` };
  }
  if ('import_fhir' in step) {
    const imported = await importFhirResources(timed, {
      namespace: NAMESPACE,
      document: step.import_fhir,
      trigger: 'person',
    });
    if (!imported.ok) return imported.error;
    const failed = imported.value.entries.find((entry) => entry.outcome === 'failed');
    return failed?.error ?? null;
  }
  if ('decide_proposal' in step) return decideProposal(timed, step.decide_proposal);
  if ('purge_entity' in step) return purgeEntityByName(timed, step.purge_entity);
  if ('purge' in step) return purgeByLocator(timed, step.purge);
  if ('give_feedback' in step) {
    const feedback = step.give_feedback;
    const reported = await findCurrentFact(deps, feedback, at);
    if (!reported.ok) return reported.error;
    const given = await giveFeedback(
      { ...timed, feedbackResponder: actOnFeedback },
      {
        namespace: NAMESPACE,
        factId: reported.value.fact.id,
        signal: feedback.signal,
        comment: feedback.comment ?? null,
        trigger: 'agent',
      },
    );
    return given.ok ? null : given.error;
  }
  const change = step.change_fact;
  const target = await findCurrentFact(deps, change, at);
  if (!target.ok) return target.error;
  const changed = await changeFact(timed, {
    namespace: NAMESPACE,
    factId: target.value.fact.id,
    because: change.because,
    endedAt: change.ended_at === undefined ? null : toScenarioTime(change.ended_at),
    explanation: change.explanation,
    replacement: null,
    trigger: 'agent',
  });
  return changed.ok ? null : changed.error;
}

/**
 * The time filter of an ask, by the rule of MCP-TOOLS.md: both dates default to `now`, and
 * `as_of` takes the `known_at` date when only `known_at` is given.
 */
export function buildAskTimeFilter(ask: Ask['ask'], now: Timestamp): TimeFilter {
  const knownAt = ask.known_at === undefined ? now : toScenarioTime(ask.known_at);
  const validAt =
    ask.as_of !== undefined ? toScenarioTime(ask.as_of) : ask.known_at !== undefined ? knownAt : now;
  return { validAt, knownAt };
}

function sameSet(first: readonly string[], second: readonly string[]): boolean {
  const a = new Set(first);
  const b = new Set(second);
  return a.size === b.size && [...a].every((value) => b.has(value));
}

async function checkAsk(deps: Deps, entry: Ask, now: Timestamp): Promise<Result<AskResult>> {
  const listed = await listFactsOf(
    deps,
    entry.ask.subject,
    entry.ask.predicate,
    buildAskTimeFilter(entry.ask, now),
  );
  if (!listed.ok) return listed;
  const all = await listFactsOf(deps, entry.ask.subject, entry.ask.predicate, 'all');
  if (!all.ok) return all;

  const found = [...new Set(listed.value.map((fact) => normaliseEntityName(readFactValue(fact))))].sort();
  const returns = entry.returns.map(normaliseEntityName);
  const mustNotReturn = (entry.must_not_return ?? []).map(normaliseEntityName);
  const foundSources = listed.value.length === 1 ? (listed.value[0]?.sources.length ?? null) : null;
  const sourcesMatch = entry.sources === undefined || foundSources === entry.sources;
  const staleValues = found.filter((value) => mustNotReturn.includes(value));
  const invalidatedValues = returns.filter((value) => {
    const recorded = all.value.filter((fact) => normaliseEntityName(readFactValue(fact)) === value);
    return recorded.length > 0 && recorded.every((fact) => fact.fact.invalidatedAt !== null);
  });
  return ok({
    kind: 'ask',
    entry,
    current: entry.ask.as_of === undefined && entry.ask.known_at === undefined,
    found,
    foundSources,
    passed: sameSet(found, returns) && staleValues.length === 0 && sourcesMatch,
    staleValues,
    invalidatedValues,
  });
}

async function checkHistory(deps: Deps, entry: History): Promise<Result<HistoryResult>> {
  const all = await listFactsOf(deps, entry.history.subject, entry.history.predicate, 'all');
  if (!all.ok) return all;
  const missed = entry.superseded.filter((pair) => {
    const first = [...all.value]
      .filter((fact) => normaliseEntityName(readFactValue(fact)) === normaliseEntityName(pair.from))
      .sort(
        (a, b) => a.fact.createdAt.localeCompare(b.fact.createdAt) || a.fact.id.localeCompare(b.fact.id),
      )[0];
    return first !== undefined && first.fact.invalidatedAt === null;
  });
  // getFactHistory reaches every fact of a single-valued predicate from any one of them, but
  // for a multi-valued predicate only the facts linked by supersession. The history of each
  // fact is read, and the entries are joined by fact, so that both count every fact recorded.
  const entries = new Map<string, FactHistoryEntry>();
  for (const fact of all.value) {
    if (entries.has(fact.fact.id)) continue;
    // A scenario runs for no caller, so no read is recorded and this clock is never read.
    const history = await getFactHistory(
      { ...deps, now: () => toScenarioTime('2026-01-01') },
      { namespace: NAMESPACE, factId: fact.fact.id },
    );
    if (!history.ok) return history;
    for (const historyEntry of history.value.entries) entries.set(historyEntry.fact.id, historyEntry);
  }
  const found: SupersededPair[] = [];
  for (const historyEntry of [...entries.values()].sort((a, b) => a.fact.id.localeCompare(b.fact.id))) {
    if (historyEntry.fact.supersededByFactId === null) continue;
    const invalidation = historyEntry.auditEntries.find((audit) => audit.action === 'fact.invalidated');
    const kind = invalidation?.operation;
    if (kind === 'succession' || kind === 'correction' || kind === 'revision') {
      found.push({ from: readFactValue(historyEntry), kind });
    }
  }
  const key = (pair: SupersededPair) => `${normaliseEntityName(pair.from)}\u0000${pair.kind}`;
  const foundRows = entries.size;
  const passed =
    sameSet(found.map(key), entry.superseded.map(key)) &&
    found.length === entry.superseded.length &&
    (entry.fact_rows === undefined || entry.fact_rows === foundRows);
  return ok({ kind: 'history', entry, found, foundRows, passed, missed });
}

async function checkPending(deps: Deps, entry: Pending): Promise<Result<PendingResult>> {
  const subject = await findSubject(deps, entry.pending.subject);
  if (!subject.ok) return subject;
  const pending = await deps.store.listPendingProposals({ namespace: NAMESPACE, access: null });
  if (!pending.ok) return pending;
  const found = pending.value
    .filter(
      ({ storedFact }) =>
        storedFact.subject.id === subject.value?.id && storedFact.fact.predicate === entry.pending.predicate,
    )
    .map(({ proposal }) => proposal.supersession.kind)
    .sort();
  return ok({
    kind: 'pending',
    entry,
    found,
    passed: sameSet(found, entry.kinds) && found.length === entry.kinds.length,
  });
}

async function checkEntities(deps: Deps, entry: Entities): Promise<Result<EntitiesResult>> {
  const entities = await deps.store.findEntities({
    namespace: NAMESPACE,
    name: entry.entities.name,
    type: null,
  });
  if (!entities.ok) return entities;
  const found = entities.value.length;
  return ok({ kind: 'entities', entry, found, passed: found === entry.count });
}

async function checkTexts(deps: Deps, entry: Texts): Promise<Result<TextsResult>> {
  const sources = await listSourcesOfFacts(deps);
  if (!sources.ok) return sources;
  const found = sources.value.filter(({ content }) => content?.includes(entry.texts.containing)).length;
  return ok({ kind: 'texts', entry, found, passed: found === entry.count });
}

async function checkMentions(deps: Deps, entry: Mentions): Promise<Result<MentionsResult>> {
  const mentions = await deps.store.findNameMentions({ namespace: NAMESPACE, names: [entry.mentions.of] });
  if (!mentions.ok) return mentions;
  const { entities, facts, sources, proposals } = mentions.value;
  const found = entities.length + facts.length + sources.length + proposals.length;
  return ok({ kind: 'mentions', entry, found, passed: found === entry.count });
}

async function checkDue(deps: Deps, entry: Due, now: Timestamp): Promise<Result<DueResult>> {
  const at = entry.due.at === undefined ? now : toScenarioTime(entry.due.at);
  const listed = await listDue(
    { ...deps, now: () => at },
    { namespace: NAMESPACE, until: entry.due.until ?? null },
  );
  if (!listed.ok) return listed;
  const found = {
    lists: listed.value.due.map(({ entity, dueOn, isLate }) => ({
      name: entity.name,
      due_on: dueOn,
      late: isLate,
    })),
    undated: listed.value.undated.map(({ entity }) => entity.name),
  };
  const { lists, undated } = entry;
  return ok({
    kind: 'due',
    entry,
    found,
    passed: isDeepStrictEqual(found, { lists, undated }),
  });
}

/** Checks one expectation, by the field that says what it is. */
async function checkExpectation(deps: Deps, entry: Scenario['expect'][number], now: Timestamp) {
  if ('ask' in entry) return checkAsk(deps, entry, now);
  if ('history' in entry) return checkHistory(deps, entry);
  if ('pending' in entry) return checkPending(deps, entry);
  if ('texts' in entry) return checkTexts(deps, entry);
  if ('mentions' in entry) return checkMentions(deps, entry);
  if ('due' in entry) return checkDue(deps, entry, now);
  return checkEntities(deps, entry);
}

/**
 * Runs one scenario on a new store, a SQLite database unless another is given, and checks every expectation after the last
 * step, at the moment just after it. A step whose use case fails is recorded and ends the
 * steps; the expectations are still checked against memory as it then is.
 */
export async function runScenario(scenario: Scenario, options: ScenarioRunOptions): Promise<ScenarioResult> {
  const embedder = createFakeEmbedder();
  const openStore = options.openStore ?? openSqliteInMemory;
  const store = await openStore({ embeddingModel: embedder.model, embeddingDimensions: embedder.dimensions });
  let count = 0;
  const deps: Deps = {
    caller: null,
    store: options.wrapStore === undefined ? store : options.wrapStore(store),
    domain: options.domain,
    embedder,
    llm: options.llm,
    ...(options.judge === undefined ? {} : { judge: options.judge }),
    ...(scenario.time_zone === undefined ? {} : { timeZone: scenario.time_zone }),
    newId: () => {
      count += 1;
      return `id-${count}`;
    },
  };
  try {
    let stepFailure: ScenarioResult['stepFailure'] = null;
    for (const [index, step] of scenario.steps.entries()) {
      const failure = await applyStep(deps, step);
      if (failure !== null) {
        stepFailure = { step: index + 1, code: failure.code, message: failure.message };
        break;
      }
    }
    const lastStep = scenario.steps[scenario.steps.length - 1];
    if (lastStep === undefined) throw new Error('A scenario has at least one step.');
    const now = toTimestamp(new Date(Date.parse(toScenarioTime(lastStep.at)) + 1));

    const expectations: ExpectationResult[] = [];
    for (const entry of scenario.expect) {
      const checked = await checkExpectation(deps, entry, now);
      if (!checked.ok)
        throw new Error(`A read failed while checking "${scenario.name}": ${checked.error.message}`);
      expectations.push(checked.value);
    }
    const passed = stepFailure === null && expectations.every((result) => result.passed);
    return { name: scenario.name, stepFailure, expectations, passed };
  } finally {
    await store.close();
  }
}
