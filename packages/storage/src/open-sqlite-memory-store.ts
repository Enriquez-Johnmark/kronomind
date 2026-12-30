import { join } from 'node:path';
import { err, type MemoryStore, ok, type Result, toTimestamp } from '@kronomind/core';
import type { Database } from 'better-sqlite3';
import { createCommit } from './create-commit.ts';
import { createReads } from './create-reads.ts';
import { createCallers } from './create-callers.ts';
import { createReadRecords } from './create-read-records.ts';
import { createUsage } from './create-usage.ts';
import { findEmbeddingModelMismatch } from './embedding-model.ts';
import { openConnection } from './open-connection.ts';
import { runMigrations } from './run-migrations.ts';

const MIGRATIONS_DIRECTORY = join(import.meta.dirname, '..', 'migrations');

export type SqliteMemoryStoreOptions = {
  /** The database file, created if it does not exist. `:memory:` gives a private database. */
  readonly path: string;
  /** The name of the embedding model whose vectors this database holds. */
  readonly embeddingModel: string;
  /** The size of that model's vectors. */
  readonly embeddingDimensions: number;
};

/** Runs a read and turns what the driver or a row mapper throws into `storage_failed`. */
function read<Value>(run: () => Result<Value>): Promise<Result<Value>> {
  try {
    return Promise.resolve(run());
  } catch (cause) {
    const reason = cause instanceof Error ? cause.message : String(cause);
    return Promise.resolve(err('storage_failed', `The read failed. ${reason}`, { cause }));
  }
}

/**
 * Opens a SQLite file as a memory store: applies the connection settings, loads the vector
 * extension and brings the schema up to date. Returns `storage_failed` when the file cannot
 * be opened or its migration history does not match this version.
 */
export function openSqliteMemoryStore(options: SqliteMemoryStoreOptions): Result<MemoryStore> {
  let db: Database;
  try {
    db = openConnection(options.path);
  } catch (cause) {
    const reason = cause instanceof Error ? cause.message : String(cause);
    return err('storage_failed', `The database ${options.path} could not be opened. ${reason}`, { cause });
  }
  try {
    // The one time not taken from a caller's clock: it records when this file's schema was
    // brought up to date, and is not part of memory.
    const migrated = runMigrations({ db, directory: MIGRATIONS_DIRECTORY, now: toTimestamp(new Date()) });
    if (!migrated.ok) {
      db.close();
      return migrated;
    }
    const embeddingModel = { model: options.embeddingModel, dimensions: options.embeddingDimensions };
    const mismatch = findEmbeddingModelMismatch(db, embeddingModel);
    if (mismatch !== null) {
      db.close();
      return mismatch;
    }
    const commit = createCommit(db, embeddingModel);
    const reads = createReads(db, embeddingModel);
    const usageMethods = createUsage(db);
    const callerMethods = createCallers(db);
    const readRecordMethods = createReadRecords(db);
    // A caller write is outside `commit`, like a usage write; a driver error is storage_failed.
    const writeOutsideCommit = (run: () => Result<null>): Promise<Result<null>> => {
      try {
        return Promise.resolve(run());
      } catch (cause) {
        const reason = cause instanceof Error ? cause.message : String(cause);
        return Promise.resolve(
          err('storage_failed', `The write outside a commit failed. ${reason}`, { cause }),
        );
      }
    };
    const store: MemoryStore = {
      commit: (changeSet) => Promise.resolve(commit(changeSet)),
      findEntities: (query) => read(() => ok(reads.findEntities(query))),
      getFact: (query) => read(() => ok(reads.getFact(query))),
      listFacts: (query) => read(() => reads.listFacts(query)),
      searchFactsByVector: (query) => read(() => reads.searchFactsByVector(query)),
      searchFactsByKeyword: (query) => read(() => reads.searchFactsByKeyword(query)),
      getSource: (query) => read(() => ok(reads.getSource(query))),
      listAuditEntries: (query) => read(() => ok(reads.listAuditEntries(query))),
      listFactsOfSources: (query) => read(() => ok(reads.listFactsOfSources(query))),
      findSourcesByContentHash: (query) => read(() => ok(reads.findSourcesByContentHash(query))),
      findNameMentions: (query) => read(() => ok(reads.findNameMentions(query))),
      listFeedback: (query) => read(() => ok(reads.listFeedback(query))),
      listEntities: (query) => read(() => reads.listEntities(query)),
      listUnusedFacts: (query) => read(() => reads.listUnusedFacts(query)),
      listVerifications: (query) => read(() => ok(reads.listVerifications(query))),
      listStaleFacts: (query) => read(() => reads.listStaleFacts(query)),
      listOrphanedFacts: (query) => read(() => reads.listOrphanedFacts(query)),
      listEntityMerges: (query) => read(() => ok(reads.listEntityMerges(query))),
      listEntityMergeProposals: (query) => read(() => ok(reads.listEntityMergeProposals(query))),
      listPendingProposals: (query) => read(() => ok(reads.listPendingProposals(query))),
      listProposalsOfFact: (query) => read(() => ok(reads.listProposalsOfFact(query))),
      recordFactUsage: (usage) => {
        try {
          usageMethods.recordFactUsage(usage);
          return Promise.resolve(ok(null));
        } catch (cause) {
          const reason = cause instanceof Error ? cause.message : String(cause);
          return Promise.resolve(err('storage_failed', `The usage write failed. ${reason}`, { cause }));
        }
      },
      createCaller: (input) => writeOutsideCommit(() => callerMethods.createCaller(input)),
      addCallerToken: (token) => writeOutsideCommit(() => callerMethods.addCallerToken(token)),
      revokeCaller: (input) => writeOutsideCommit(() => callerMethods.revokeCaller(input)),
      revokeCallerToken: (input) => writeOutsideCommit(() => callerMethods.revokeCallerToken(input)),
      listCallers: (query) => read(() => ok(callerMethods.listCallers(query))),
      recordRead: (record) => writeOutsideCommit(() => readRecordMethods.recordRead(record)),
      listReadRecords: (query) => read(() => readRecordMethods.listReadRecords(query)),
      findCallerByTokenDigest: (query) => read(() => ok(callerMethods.findCallerByTokenDigest(query))),
      getFactUsage: (query) => read(() => ok(usageMethods.getFactUsage(query))),
      getUsageTrackingStart: (query) => read(() => ok(usageMethods.getUsageTrackingStart(query))),
      close: () => {
        db.close();
        return Promise.resolve();
      },
    };
    return ok(store);
  } catch (cause) {
    db.close();
    const reason = cause instanceof Error ? cause.message : String(cause);
    return err('storage_failed', `The database ${options.path} could not be prepared. ${reason}`, { cause });
  }
}
