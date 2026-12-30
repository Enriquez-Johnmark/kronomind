import { err, type MemoryStore, ok, type Result } from '@kronomind/core';
import { createPostgresBookkeeping } from './create-postgres-bookkeeping.ts';
import { createPostgresCommit } from './create-postgres-commit.ts';
import { createPostgresReads } from './create-postgres-reads.ts';
import { isUniqueViolation } from './is-unique-violation.ts';
import { openPostgresDatabase, type PostgresDatabaseOptions } from './open-postgres-database.ts';

/** The options of `openPostgresDatabase`, with the schema `public` when it is left out (ADR 0039, 5). */
export type PostgresMemoryStoreOptions = Omit<PostgresDatabaseOptions, 'schema'> & {
  readonly schema?: string;
};

/** Runs a store method and turns what the driver or a row mapper throws into `storage_failed`. */
async function guarded<Value>(what: string, run: () => Promise<Result<Value>>): Promise<Result<Value>> {
  try {
    return await run();
  } catch (cause) {
    const reason = cause instanceof Error ? cause.message : String(cause);
    // Another connection wrote the same identifier between the check and the insert.
    if (isUniqueViolation(cause)) return err('already_exists', `The ${what} was refused: ${reason}`);
    return err('storage_failed', `The ${what} failed. ${reason}`, { cause });
  }
}

/**
 * Opens a schema of a Postgres database as a memory store (ADR 0039): one pool, the schema brought
 * up to date, and its vectors checked against the model. It answers every method as the SQLite
 * store does, and passes the same contract suite. Returns `storage_failed` when the database
 * cannot be reached or its migration history does not match this version.
 */
export async function openPostgresMemoryStore(
  options: PostgresMemoryStoreOptions,
): Promise<Result<MemoryStore>> {
  const opened = await openPostgresDatabase({ ...options, schema: options.schema ?? 'public' });
  if (!opened.ok) return opened;
  const { pool, close } = opened.value;
  const embeddingModel = { model: options.embeddingModel, dimensions: options.embeddingDimensions };
  const commit = createPostgresCommit(pool, embeddingModel);
  const reads = createPostgresReads(pool, embeddingModel);
  const bookkeeping = createPostgresBookkeeping(pool);
  const read = <Value>(run: () => Promise<Result<Value>>) => guarded('read', run);
  const write = <Value>(run: () => Promise<Result<Value>>) => guarded('write outside a commit', run);
  const store: MemoryStore = {
    commit: (changeSet) => guarded('commit', () => commit(changeSet)),
    findEntities: (query) => read(() => reads.findEntities(query)),
    getFact: (query) => read(() => reads.getFact(query)),
    listFacts: (query) => read(() => reads.listFacts(query)),
    searchFactsByVector: (query) => read(() => reads.searchFactsByVector(query)),
    searchFactsByKeyword: (query) => read(() => reads.searchFactsByKeyword(query)),
    getSource: (query) => read(() => reads.getSource(query)),
    listAuditEntries: (query) => read(() => reads.listAuditEntries(query)),
    listFactsOfSources: (query) => read(() => reads.listFactsOfSources(query)),
    findSourcesByContentHash: (query) => read(() => reads.findSourcesByContentHash(query)),
    findNameMentions: (query) => read(() => reads.findNameMentions(query)),
    listFeedback: (query) => read(() => reads.listFeedback(query)),
    listEntities: (query) => read(() => reads.listEntities(query)),
    listUnusedFacts: (query) => read(() => reads.listUnusedFacts(query)),
    listVerifications: (query) => read(() => reads.listVerifications(query)),
    listStaleFacts: (query) => read(() => reads.listStaleFacts(query)),
    listOrphanedFacts: (query) => read(() => reads.listOrphanedFacts(query)),
    listEntityMerges: (query) => read(() => reads.listEntityMerges(query)),
    listEntityMergeProposals: (query) => read(() => reads.listEntityMergeProposals(query)),
    listPendingProposals: (query) => read(() => reads.listPendingProposals(query)),
    listProposalsOfFact: (query) => read(() => reads.listProposalsOfFact(query)),
    recordFactUsage: (usage) => write(() => bookkeeping.recordFactUsage(usage)),
    createCaller: (input) => write(() => bookkeeping.createCaller(input)),
    addCallerToken: (token) => write(() => bookkeeping.addCallerToken(token)),
    revokeCaller: (input) => write(() => bookkeeping.revokeCaller(input)),
    revokeCallerToken: (input) => write(() => bookkeeping.revokeCallerToken(input)),
    listCallers: (query) => read(() => bookkeeping.listCallers(query)),
    recordRead: (record) => write(() => bookkeeping.recordRead(record)),
    listReadRecords: (query) => read(() => bookkeeping.listReadRecords(query)),
    findCallerByTokenDigest: (query) => read(() => bookkeeping.findCallerByTokenDigest(query)),
    getFactUsage: (query) => read(() => bookkeeping.getFactUsage(query)),
    getUsageTrackingStart: (query) => read(() => bookkeeping.getUsageTrackingStart(query)),
    close,
  };
  return ok(store);
}
