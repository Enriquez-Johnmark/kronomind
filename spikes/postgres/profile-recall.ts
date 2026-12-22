// Throwaway profile for EPIC-18, FL-131: the store's recall on the benchmark's five questions at
// 100,000 facts, with the real embedder and statistics gathered, each store call timed. Not the
// implementation. It needs the workspace's packages, which a spike folder cannot import, so copy it
// into apps/mcp-server/src, run it from the repository root, and delete the copy:
//   cp spikes/postgres/profile-recall.ts apps/mcp-server/src/zz-profile-recall.ts
//   PGUSER=... PGPASSWORD=... KRONOMIND_TEST_POSTGRES_URL=postgres://127.0.0.1:5433/db node apps/mcp-server/src/zz-profile-recall.ts [--keep]
// With --keep it leaves its schema for keyword.mjs and prints its name; otherwise it drops it.
import { join } from 'node:path';
import { type MemoryStore, parseDateInput } from '@kronomind/core';
import { createLocalEmbedder } from '@kronomind/embedder';
import { recall } from '@kronomind/graph-rag';
import { buildSyntheticNamespace } from '../evals/benchmark/build-synthetic-namespace.ts';
import { openThrowawayPostgresStore } from '../evals/open-throwaway-postgres-store.ts';

const QUESTIONS = [
  'Which conventions does repo-12 follow?',
  'Who uses squash merges and semantic versioning?',
  'What does the team do about release trains and canary deploys?',
  'Which repositories follow trunk based development?',
  'How are feature flags and rollbacks handled?',
];
const at = (date: string) => {
  const parsed = parseDateInput(date);
  if (!parsed.ok) throw new Error(parsed.error.message);
  return parsed.value;
};
const embedder = createLocalEmbedder({
  cacheDirectory: join(import.meta.dirname, '..', '..', '..', '.cache', 'models'),
  allowDownload: true,
});
const { store, analyzeSchema, dropSchema } = await openThrowawayPostgresStore('profile', {
  embeddingModel: embedder.model,
  embeddingDimensions: embedder.dimensions,
});
const keep = process.argv.includes('--keep');
try {
  const built = await buildSyntheticNamespace(store, {
    namespace: 'bench:benchmark',
    size: 100_000,
    seed: 20261116,
    dimensions: embedder.dimensions,
    createdAt: at('2026-01-01'),
  });
  if (!built.ok) throw new Error(built.error.message);
  await analyzeSchema();
  const times: Record<string, number[]> = {};
  // Times every call of the store's methods, keyed by the method's name.
  const timed = new Proxy(store, {
    get(target, key) {
      const value = Reflect.get(target, key);
      if (typeof value !== 'function') return value;
      return async (...args: unknown[]) => {
        const started = performance.now();
        const result = await value.apply(target, args);
        (times[String(key)] ??= []).push(performance.now() - started);
        return result;
      };
    },
  });
  let count = 0;
  for (let round = 0; round < 3; round += 1) {
    for (const question of QUESTIONS) {
      const started = performance.now();
      const result = await recall(
        { store: timed as MemoryStore, embedder, now: () => at('2026-06-01'), newId: () => `p-${count++}`, caller: null },
        { namespace: 'bench:benchmark', question, validAt: null, knownAt: null, limit: 10 },
      );
      if (!result.ok) throw new Error(result.error.message);
      if (round === 2) console.log(`recall ${(performance.now() - started).toFixed(0)} ms: ${question}`);
    }
  }
  const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;
  for (const [method, values] of Object.entries(times)) {
    console.log(`${method} calls ${values.length} median ${median(values).toFixed(1)} max ${Math.max(...values).toFixed(1)}`);
  }
} finally {
  await store.close();
  // The helper names its first schema purpose_pid_1.
  if (keep) console.log(`kept schema profile_${process.pid}_1`);
  else await dropSchema();
}
