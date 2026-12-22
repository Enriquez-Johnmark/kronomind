// The performance benchmark of FL-066: recall, record_fact and server start on namespaces of
// 10,000 and 100,000 facts, against the budgets of REQ-35. Run by hand or by the scheduled
// eval job: it needs the real embedding model and takes minutes. It sits in src, not evals,
// because it builds the local embedder and starts main.ts (the precedent of FL-033).

import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { arch, cpus, release, tmpdir, type } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { softwareDevelopmentDomain } from '@kronomind/adapters';
import {
  type Caller,
  type Embedder,
  type MemoryStore,
  parseDateInput,
  type Timestamp,
} from '@kronomind/core';
import { createLocalEmbedder } from '@kronomind/embedder';
import { recall, recordStructuredFacts, remember } from '@kronomind/graph-rag';
import { openSqliteMemoryStore } from '@kronomind/storage';
import {
  type BenchmarkRow,
  formatBenchmarkTable,
  judgeRow,
  percentile,
} from '../evals/benchmark/benchmark-budgets.ts';
import { buildSyntheticNamespace } from '../evals/benchmark/build-synthetic-namespace.ts';
import { openThrowawayPostgresStore } from '../evals/open-throwaway-postgres-store.ts';
import {
  createAnthropicLlmClient,
  createAnthropicMessageSender,
  DEFAULT_LLM_MODELS,
} from './create-anthropic-llm-client.ts';
import { INITIALIZE_REQUEST, startServerProcess, waitFor } from './testing/server-process.ts';

/** The one place in the evals that reads the real time: durations, in milliseconds. */
type Clock = () => number;
const clock: Clock = () => performance.now();

const NAMESPACE = 'bench:benchmark';
const SEED = 20261116;
const QUESTIONS = [
  'Which conventions does repo-12 follow?',
  'Who uses squash merges and semantic versioning?',
  'What does the team do about release trains and canary deploys?',
  'Which repositories follow trunk based development?',
  'How are feature flags and rollbacks handled?',
];
const RECALL_REPEATS = 10;
const RECORD_REPEATS = 20;
const SERVER_STARTS = 5;
const REMEMBER_REPEATS = 3;

function at(date: string): Timestamp {
  const parsed = parseDateInput(date);
  if (!parsed.ok) throw new Error(parsed.error.message);
  return parsed.value;
}
const NOW = at('2026-06-01');

/** Identifiers that count up from a prefix, so that new rows never collide with the generator's. */
function countingIds(prefix: string): () => string {
  let count = 0;
  return () => {
    count += 1;
    return `${prefix}-${count}`;
  };
}
const now = () => NOW;

/** An embedder that adds the time spent inside it to a running total, so it can be subtracted. */
function timeEmbedder(inner: Embedder, timeClock: Clock) {
  const spent = { total: 0 };
  const embedder: Embedder = {
    model: inner.model,
    dimensions: inner.dimensions,
    async embed(texts, purpose) {
      const start = timeClock();
      const result = await inner.embed(texts, purpose);
      spent.total += timeClock() - start;
      return result;
    },
  };
  return { embedder, spent };
}

/**
 * Durations of `recall`, after one warm-up call, over every question a fixed number of times,
 * for no caller as the MCP server reads, or for a caller of the API (FL-108, FL-109).
 */
async function measureRecall(
  store: MemoryStore,
  embedder: Embedder,
  timeClock: Clock,
  caller: Caller | null,
): Promise<number[]> {
  // One counter for the whole measurement: each read record of a caller needs its own identifier.
  const newId = countingIds(caller === null ? 'bench-read' : `bench-read-${caller.id}`);
  const ask = async (question: string) => {
    const result = await recall(
      { store, embedder, now, newId, caller },
      { namespace: NAMESPACE, question, validAt: null, knownAt: null, limit: 10 },
    );
    if (!result.ok) throw new Error(`recall failed: ${result.error.code}: ${result.error.message}`);
  };
  await ask(QUESTIONS[0] ?? 'warm-up');
  const durations: number[] = [];
  for (let repeat = 0; repeat < RECALL_REPEATS; repeat += 1) {
    for (const question of QUESTIONS) {
      const start = timeClock();
      await ask(question);
      durations.push(timeClock() - start);
    }
  }
  return durations;
}

/** A caller of the benchmark's namespace with one access label, stored so that its reads can name it. */
async function createBenchmarkCaller(store: MemoryStore): Promise<Caller> {
  const caller: Caller = {
    id: 'bench-caller',
    namespace: NAMESPACE,
    name: 'Benchmark caller',
    accessLabels: ['bench:label'],
    canApprove: false,
    createdAt: now(),
    revokedAt: null,
  };
  const created = await store.createCaller({
    caller,
    token: {
      id: 'bench-caller-token',
      callerId: caller.id,
      namespace: NAMESPACE,
      digest: '0'.repeat(64),
      createdAt: now(),
      revokedAt: null,
    },
  });
  if (!created.ok) throw new Error(created.error.message);
  return caller;
}

/** Durations of `recordStructuredFacts` for one new fact each, without the time inside the embedder. */
async function measureRecordFact(
  store: MemoryStore,
  embedder: Embedder,
  size: number,
  timeClock: Clock,
): Promise<number[]> {
  const timed = timeEmbedder(embedder, timeClock);
  // The benchmark of FL-066 measures the MCP server's path, which has no caller.
  const deps = {
    caller: null,
    store,
    embedder: timed.embedder,
    domain: softwareDevelopmentDomain,
    now,
    newId: countingIds(`bench-new-${size}`),
  };
  const durations: number[] = [];
  for (let repeat = 0; repeat < RECORD_REPEATS; repeat += 1) {
    const embedBefore = timed.spent.total;
    const start = timeClock();
    const result = await recordStructuredFacts(deps, {
      namespace: NAMESPACE,
      facts: [
        {
          subject: { type: 'repository', name: `bench-new-repo-${repeat}` },
          predicate: 'follows_convention',
          object: { kind: 'entity', type: 'convention', name: `benchmark convention ${repeat}` },
          statement: `bench-new-repo-${repeat} follows benchmark convention ${repeat}.`,
          confidence: 1,
          validFrom: null,
          validTo: null,
        },
      ],
      source: { kind: 'agent_note', locator: null, version: null },
      trigger: 'agent',
    });
    const total = timeClock() - start;
    if (!result.ok) throw new Error(`record_fact failed: ${result.error.code}: ${result.error.message}`);
    durations.push(total - (timed.spent.total - embedBefore));
  }
  return durations;
}

/** The time from starting main.ts until it answers the initialise request, once per start. */
async function measureServerStart(databasePath: string, home: string, timeClock: Clock): Promise<number[]> {
  const entry = join(import.meta.dirname, 'main.ts');
  const durations: number[] = [];
  for (let attempt = 0; attempt < SERVER_STARTS; attempt += 1) {
    const start = timeClock();
    const server = startServerProcess(
      entry,
      { KRONOMIND_DB: databasePath, KRONOMIND_NAMESPACE: NAMESPACE },
      home,
    );
    server.send(INITIALIZE_REQUEST);
    await waitFor(() => server.readStandardOutput().includes('"id":1'), 30_000);
    durations.push(timeClock() - start);
    server.close();
    const finished = await server.finished;
    if (finished.code !== 0)
      throw new Error(`The server exited with ${finished.code}: ${finished.standardError}`);
  }
  return durations;
}

/** The time of `remember` with the real model, when a key is set. Reported, not budgeted. */
async function measureRemember(
  store: MemoryStore,
  embedder: Embedder,
  timeClock: Clock,
): Promise<BenchmarkRow> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (apiKey === undefined || apiKey === '') {
    return {
      label: 'remember, median (reported)',
      value: null,
      budgetName: null,
      note: 'not measured: ANTHROPIC_API_KEY is not set',
    };
  }
  const llm = createAnthropicLlmClient({
    apiKey,
    models: DEFAULT_LLM_MODELS,
    logUsage: () => {},
    sendMessage: createAnthropicMessageSender(),
  });
  const deps = {
    caller: null,
    store,
    embedder,
    llm,
    domain: softwareDevelopmentDomain,
    now,
    newId: countingIds('bench-remember'),
  };
  const durations: number[] = [];
  for (let repeat = 0; repeat < REMEMBER_REPEATS; repeat += 1) {
    const start = timeClock();
    const result = await remember(deps, {
      namespace: NAMESPACE,
      text: `bench-remember-repo-${repeat} follows the convention of benchmark reviews ${repeat}.`,
      source: { kind: 'agent_note', locator: null, version: null },
      trigger: 'agent',
    });
    durations.push(timeClock() - start);
    if (!result.ok) throw new Error(`remember failed: ${result.error.code}: ${result.error.message}`);
  }
  return { label: 'remember, median (reported)', value: percentile(durations, 50), budgetName: null };
}

/** The SQLite version that better-sqlite3 bundles, read in the storage package where it is installed. */
function readSqliteVersion(): string {
  const storageDirectory = join(import.meta.dirname, '..', '..', '..', 'packages', 'storage');
  return execFileSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      "import Database from 'better-sqlite3'; process.stdout.write(new Database(':memory:').prepare('SELECT sqlite_version() AS v').get().v);",
    ],
    { cwd: storageDirectory, encoding: 'utf8' },
  );
}

function describeMachine(): string[] {
  const processors = cpus();
  return [
    `Operating system: ${type()} ${release()}`,
    `Processor: ${arch()}, ${processors[0]?.model ?? 'unknown model'}, ${processors.length} cores`,
    `Node.js ${process.version}, SQLite ${readSqliteVersion()}`,
  ];
}

const cacheDirectory = join(import.meta.dirname, '..', '..', '..', '.cache', 'models');
const embedder = createLocalEmbedder({ cacheDirectory, allowDownload: true });
const directory = mkdtempSync(join(tmpdir(), 'kronomind-bench-'));
/**
 * Builds the synthetic namespace of one size in a store and measures what the store answers:
 * recall, for no caller and for a caller, and record_fact. The same for SQLite and Postgres (FL-130).
 */
async function measureStore({
  store,
  size,
  onPostgres,
  afterBuild = async () => {},
}: {
  readonly store: MemoryStore;
  readonly size: number;
  /** Whether the store is the Postgres one, which each label then says. */
  readonly onPostgres: boolean;
  /** Runs once the facts are in, before anything is measured. */
  readonly afterBuild?: () => Promise<void>;
}): Promise<BenchmarkRow[]> {
  const storeLabel = onPostgres ? ', on Postgres' : '';
  const rows: BenchmarkRow[] = [];
  const buildStart = clock();
  const built = await buildSyntheticNamespace(store, {
    namespace: NAMESPACE,
    size,
    seed: SEED,
    dimensions: embedder.dimensions,
    createdAt: at('2026-01-01'),
  });
  if (!built.ok) throw new Error(built.error.message);
  process.stderr.write(
    `Built ${size} facts${storeLabel} in ${((clock() - buildStart) / 1000).toFixed(1)} s.\n`,
  );
  await afterBuild();
  const label = `${size === 10_000 ? '10,000' : '100,000'} facts${storeLabel}`;
  const recallDurations = await measureRecall(store, embedder, clock, null);
  rows.push(
    { label: `recall, ${label}, p50`, value: percentile(recallDurations, 50), budgetName: null },
    {
      label: `recall, ${label}, p95`,
      value: percentile(recallDurations, 95),
      budgetName: size === 10_000 ? 'recall_10k_p95' : 'recall_100k_p95',
    },
  );
  // The same questions for a caller of the API: every read checks the sources of each fact
  // against its labels (ADR 0031). The synthetic sources are all open, so every fact passes.
  const callerDurations = await measureRecall(store, embedder, clock, await createBenchmarkCaller(store));
  rows.push({
    label: `recall for a caller with an access label, ${label}, p95`,
    value: percentile(callerDurations, 95),
    budgetName: null,
  });
  const recordDurations = await measureRecordFact(store, embedder, size, clock);
  rows.push(
    {
      label: `record_fact excluding embedding, ${label}, p50`,
      value: percentile(recordDurations, 50),
      budgetName: null,
    },
    {
      label: `record_fact excluding embedding, ${label}, p95`,
      value: percentile(recordDurations, 95),
      budgetName: 'record_fact_p95',
    },
  );
  return rows;
}

const rows: BenchmarkRow[] = [];
try {
  for (const size of [10_000, 100_000]) {
    const path = join(directory, `bench-${size}.db`);
    const opened = openSqliteMemoryStore({
      path,
      embeddingModel: embedder.model,
      embeddingDimensions: embedder.dimensions,
    });
    if (!opened.ok) throw new Error(opened.error.message);
    const store = opened.value;
    rows.push(...(await measureStore({ store, size, onPostgres: false })));
    if (size === 10_000) rows.push(await measureRemember(store, embedder, clock));
    await store.close();
    if (size === 10_000) {
      const starts = await measureServerStart(path, directory, clock);
      rows.push({
        label: `server start, median of ${SERVER_STARTS}`,
        value: percentile(starts, 50),
        budgetName: 'server_start_median',
      });
    }
  }
  // With --postgres, the same store measurements on the Postgres store, in a schema per size of
  // the database KRONOMIND_TEST_POSTGRES_URL names, dropped afterwards. remember and the server
  // start are of the MCP server, which runs on SQLite only.
  if (process.argv.includes('--postgres')) {
    for (const size of [10_000, 100_000]) {
      const { store, analyzeSchema, dropSchema } = await openThrowawayPostgresStore('benchmark', {
        embeddingModel: embedder.model,
        embeddingDimensions: embedder.dimensions,
      });
      try {
        rows.push(...(await measureStore({ store, size, onPostgres: true, afterBuild: analyzeSchema })));
      } finally {
        await store.close();
        await dropSchema();
      }
    }
  }
} finally {
  rmSync(directory, { recursive: true, force: true });
}

const judged = rows.map((row) => judgeRow(row));
process.stdout.write(`${formatBenchmarkTable(judged, describeMachine())}\n`);
process.exitCode = judged.some((row) => row.outcome === 'missed') ? 1 : 0;
