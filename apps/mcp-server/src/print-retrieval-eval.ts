// `pnpm eval:retrieval`: measures recall with the real local embedder on the eval data, for
// each entry of RETRIEVAL_EVAL_SETTINGS, and prints the table. With `--postgres`, it measures the
// Postgres store in the database KRONOMIND_TEST_POSTGRES_URL names, a new schema per setting,
// dropped afterwards (FL-130). The model is kept in
// .cache/models at the repository root, as for `pnpm eval`; the first run downloads it. It is in
// src, beside the live check of the LLM client, because only src may build the real embedder.
import { join } from 'node:path';
import type { OpenStore } from '../evals/open-sqlite-in-memory.ts';
import { openThrowawayPostgresStore } from '../evals/open-throwaway-postgres-store.ts';
import {
  formatRetrievalTable,
  measureRetrieval,
  RETRIEVAL_EVAL_SETTINGS,
} from '../evals/retrieval/measure-retrieval.ts';
import { readRetrievalCases } from '../evals/retrieval/retrieval-cases.ts';
import { createLocalEmbedder } from '@kronomind/embedder';

const cacheDirectory = join(import.meta.dirname, '..', '..', '..', '.cache', 'models');
const embedder = createLocalEmbedder({ cacheDirectory, allowDownload: true });

const dropSchemas: (() => Promise<void>)[] = [];
const openStore: OpenStore | undefined = process.argv.includes('--postgres')
  ? async (model) => {
      const opened = await openThrowawayPostgresStore('retrieval_eval', model);
      dropSchemas.push(opened.dropSchema);
      return opened.store;
    }
  : undefined;
try {
  const rows = await measureRetrieval(embedder, readRetrievalCases(), RETRIEVAL_EVAL_SETTINGS, openStore);
  process.stdout.write(`${openStore === undefined ? 'SQLite' : 'Postgres'}\n${formatRetrievalTable(rows)}\n`);
} finally {
  for (const dropSchema of dropSchemas) await dropSchema();
}
