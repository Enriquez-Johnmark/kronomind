// The composition root of the HTTP API (FL-107): the one place that reads the environment and
// names the concrete implementations. Nothing here may be used with patient data: the read log
// arrives in FL-109, and the safeguards of ADR 0029 that are not code remain.
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname } from 'node:path';
import { toTimestamp } from '@kronomind/core';
import { createLocalEmbedder } from '@kronomind/embedder';
import { openSqliteMemoryStore } from '@kronomind/storage';
import { createApi } from './create-api.ts';
import { readApiConfiguration } from './read-api-configuration.ts';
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
const { databasePath, modelCacheDirectory, domain, host, port } = configuration.value;

mkdirSync(dirname(databasePath), { recursive: true });
const embedder = createLocalEmbedder({ cacheDirectory: modelCacheDirectory, allowDownload: true });
const opened = openSqliteMemoryStore({
  path: databasePath,
  embeddingModel: embedder.model,
  embeddingDimensions: embedder.dimensions,
});
if (!opened.ok) {
  await sayWhyItStops(`${opened.error.code}: ${opened.error.message}`);
  process.exit(1);
}

const app = createApi({
  store: opened.value,
  embedder,
  domain,
  now: () => toTimestamp(new Date()),
  newId: () => randomUUID(),
  log,
});
const server = await startApiServer(app, { host, port });
log(`listening on http://${host}:${server.port}, domain ${domain.name}. Not for patient data.`);

// Closing on a stop signal ends the open connections and the database cleanly.
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    void server.close().then(() => opened.value.close());
  });
}
