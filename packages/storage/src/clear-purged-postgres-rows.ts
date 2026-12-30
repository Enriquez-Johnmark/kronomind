import { setTimeout as wait } from 'node:timers/promises';
import { err, ok, type Result } from '@kronomind/core';
import type pg from 'pg';
import { isPostgresSchemaName } from './is-postgres-schema-name.ts';
import { type PostgresSchemaAddress, runOnPostgresConnection } from './run-on-postgres-connection.ts';

/** The tables whose text or rows a purge replaces or deletes. */
const PURGED_TABLES = ['source', 'fact', 'entity', 'proposed_change', 'fact_embedding'] as const;
/** The planner's statistics, which hold sample values of every column. */
const STATISTICS_TABLE = 'pg_statistic';
/** How long the clearing waits for a table another transaction uses. */
const DEFAULT_LOCK_TIMEOUT_MS = 30_000;
/** How long the whole clearing waits for other transactions to end that still see old rows. */
const DEFAULT_OLD_ROWS_PATIENCE_MS = 5_000;
const RETRY_AFTER_MS = 250;
/** PostgreSQL's error code `lock_not_available`, sent when `lock_timeout` passes. */
const LOCK_NOT_AVAILABLE = '55P03';
/** The code of a notice that is information and not a warning, `successful_completion`. */
const INFORMATION = '00000';

/**
 * A table that may still hold purged text, and why: another transaction keeps its old rows, it
 * stayed locked, this role may not vacuum it, or the server did not say that it was done.
 */
export type UnfinishedTable = {
  readonly table: string;
  readonly reason: 'old_rows_kept' | 'locked' | 'not_permitted' | 'not_confirmed';
};

/** Runs one statement and returns the notices the server sent with it, or null when a lock timed out. */
async function runWithNotices(client: pg.Client, statement: string) {
  const notices: { code?: string | undefined; routine?: string | undefined; detail?: string | undefined }[] =
    [];
  const listen = (notice: (typeof notices)[number]) => notices.push(notice);
  client.on('notice', listen);
  try {
    await client.query(statement);
    return notices;
  } catch (cause) {
    if (cause instanceof Error && 'code' in cause && cause.code === LOCK_NOT_AVAILABLE) return null;
    throw cause;
  } finally {
    client.off('notice', listen);
  }
}

/** Rewrites one table without its old rows, and says why it did not finish, or null when it did. */
async function rewriteTable(client: pg.Client, table: string): Promise<UnfinishedTable['reason'] | null> {
  const notices = await runWithNotices(client, `VACUUM (FULL, VERBOSE) ${table}`);
  if (notices === null) return 'locked';
  // A table the role may not vacuum is skipped with a warning, not an error.
  if (notices.some((notice) => notice.code !== INFORMATION)) return 'not_permitted';
  // The detail starts with the number of old rows kept; the words around it are in the server's language.
  const kept = notices
    .filter((notice) => notice.routine === 'copy_table_data')
    .flatMap((notice) => notice.detail?.match(/\d+/u)?.[0] ?? []);
  if (kept.length === 0) return 'not_confirmed';
  return kept.every((count) => Number(count) === 0) ? null : 'old_rows_kept';
}

/**
 * Rewrites one table again while another transaction keeps its old rows and there is patience left.
 * A short read that began just before is enough to keep them, so a busy API would otherwise make
 * every clearing look unfinished. Only the waiting is counted: rewriting a large table takes none
 * of the patience the tables after it need.
 */
async function rewriteWithPatience(client: pg.Client, table: string, patience: { leftMs: number }) {
  let reason = await rewriteTable(client, table);
  while (reason === 'old_rows_kept' && patience.leftMs > 0) {
    patience.leftMs -= RETRY_AFTER_MS;
    await wait(RETRY_AFTER_MS);
    reason = await rewriteTable(client, table);
  }
  return reason;
}

/** Replaces the sample values the planner keeps of one table, and says why it did not, or null when it did. */
async function renewStatistics(client: pg.Client, table: string): Promise<UnfinishedTable['reason'] | null> {
  const notices = await runWithNotices(client, `ANALYZE ${table}`);
  if (notices === null) return 'locked';
  return notices.some((notice) => notice.code !== INFORMATION) ? 'not_permitted' : null;
}

/**
 * Removes what a purge leaves in the files of a Postgres database (ADR 0047): rewrites the tables a
 * purge touches with `VACUUM (FULL)`, since a plain `VACUUM` leaves the bytes of old rows, then
 * renews their statistics and rewrites those. Run it after `purgeContent` or `purgeEntity`. Each table is locked
 * while it is rewritten. `unfinished` names every table that may still hold purged text, one line
 * per table, and is empty when none does; running this again continues. The write-ahead log,
 * backups and standbys are out of its reach.
 */
export async function clearPurgedPostgresRows(
  options: PostgresSchemaAddress & {
    readonly lockTimeoutMs?: number;
    readonly oldRowsPatienceMs?: number;
  },
): Promise<Result<{ readonly unfinished: readonly UnfinishedTable[] }>> {
  const { schema, lockTimeoutMs = DEFAULT_LOCK_TIMEOUT_MS } = options;
  const patience = { leftMs: options.oldRowsPatienceMs ?? DEFAULT_OLD_ROWS_PATIENCE_MS };
  if (!isPostgresSchemaName(schema))
    return err('invalid_input', 'The schema name is not a plain identifier.');
  const unfinished = new Map<string, UnfinishedTable['reason']>();
  const note = (table: string, reason: UnfinishedTable['reason'] | null) => {
    if (reason !== null && !unfinished.has(table)) unfinished.set(table, reason);
  };
  try {
    await runOnPostgresConnection(options, async (client) => {
      // A role may be set to hear errors only, and the warnings say whether a table was skipped.
      await client.query('SET client_min_messages = notice');
      // A server or role may limit how long a statement runs, which a large table's rewrite can exceed.
      await client.query('SET statement_timeout = 0');
      await client.query("SELECT set_config('lock_timeout', $1, false)", [String(Math.trunc(lockTimeoutMs))]);
      for (const table of PURGED_TABLES)
        note(table, await rewriteWithPatience(client, `"${schema}"."${table}"`, patience));
      for (const table of PURGED_TABLES) note(table, await renewStatistics(client, `"${schema}"."${table}"`));
      note(STATISTICS_TABLE, await rewriteWithPatience(client, STATISTICS_TABLE, patience));
    });
  } catch (cause) {
    const reason = cause instanceof Error ? cause.message : String(cause);
    return err('storage_failed', `The rows the purge left could not be cleared. ${reason}`, { cause });
  }
  return ok({ unfinished: [...unfinished].map(([table, reason]) => ({ table, reason })) });
}
