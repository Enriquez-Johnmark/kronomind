// The composition root of the HTTP API (FL-107): the one place that reads the environment and
// names the concrete implementations. Nothing here may be used with patient data: the safeguards
// of ADR 0029 that are not code remain.
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname } from 'node:path';
import { type MemoryStore, type Result, toTimestamp } from '@kronomind/core';
import { createLocalEmbedder } from '@kronomind/embedder';
import { createAnthropicLlmClient, createAnthropicMessageSender, DEFAULT_LLM_MODELS } from '@kronomind/llm';
import { actOnFeedback, judgeConflicts } from '@kronomind/maintenance';
import { openPostgresMemoryStore, openSqliteMemoryStore } from '@kronomind/storage';
import { createApi } from './create-api.ts';
import { type ApiDatabase, readApiConfiguration } from './read-api-configuration.ts';
import { startApiServer } from './start-api-server.ts';

const log = (message: string) => {
  process.stderr.write(`kronomind-api: ${message}\n`);
};

/**
 * Says why the API cannot start, and resolves once the message has left standard error: a write
 * to a pipe can still be on its way when the process exits (Q-87). Written here rather than
 * shared, since `apps/mcp-server`'s copy is in another app and no package holds process output.
 */
function sayWhyItStops(message: string): Promise<void> {
  return new Promise((resolve) => {
    process.stderr.write(`kronomind-api: ${message}\n`, () => resolve());
  });
}

const configuration = readApiConfiguration(process.env, { homeDirectory: homedir() });
if (!configuration.ok) {
  await sayWhyItStops(configuration.error.message);
  process.exit(1);
}
const { database, modelCacheDirectory, domain, host, port, anthropicApiKey } = configuration.value;

const embedder = createLocalEmbedder({ cacheDirectory: modelCacheDirectory, allowDownload: true });

/** Opens the memory the configuration names: a SQLite file, or a schema of a Postgres database (FL-129). */
async function openStore(where: ApiDatabase): Promise<Result<MemoryStore>> {
  const modelOptions = { embeddingModel: embedder.model, embeddingDimensions: embedder.dimensions };
  if (where.kind === 'postgres') {
    return openPostgresMemoryStore({
      connectionString: where.connectionString,
      schema: where.schema,
      ...modelOptions,
    });
  }
  mkdirSync(dirname(where.path), { recursive: true });
  return openSqliteMemoryStore({ path: where.path, ...modelOptions });
}

const opened = await openStore(database);
if (!opened.ok) {
  await sayWhyItStops(`${opened.error.code}: ${opened.error.message}`);
  process.exit(1);
}

// The key goes to the Anthropic client and nowhere else. With none, the documents route answers
// llm_failed and every other route works (ADR 0043).
const llm = createAnthropicLlmClient({
  apiKey: anthropicApiKey,
  models: DEFAULT_LLM_MODELS,
  logUsage: (report) =>
    log(
      `${report.task} on ${report.model}: ${report.inputTokens} input tokens, ${report.outputTokens} output tokens.`,
    ),
  sendMessage: createAnthropicMessageSender(),
});

const app = createApi({
  store: opened.value,
  embedder,
  llm,
  judge: (input) => judgeConflicts({ llm }, input),
  feedbackResponder: actOnFeedback,
  domain,
  now: () => toTimestamp(new Date()),
  newId: () => randomUUID(),
  log,
});
const server = await startApiServer(app, { host, port });
log(
  `listening on http://${host}:${server.port}, domain ${domain.name}, on ${database.kind === 'postgres' ? 'Postgres' : 'SQLite'}. Not for patient data.`,
);

// Closing on a stop signal ends the open connections and the database cleanly.
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    void server.close().then(() => opened.value.close());
  });
}
