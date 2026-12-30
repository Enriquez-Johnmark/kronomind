import { clearFreedPages, clearPurgedPostgresRows, type UnfinishedTable } from '@kronomind/storage';
import type { PostgresDatabase } from './choose-command-database.ts';

/** Where the memory a command purged is: a SQLite file, or a schema of a Postgres database. */
export type PurgedDatabase = { readonly kind: 'sqlite'; readonly path: string } | PostgresDatabase;

/** What each unfinished table is said to wait for, and what the person can do about it. */
const WHAT_TO_DO: Record<UnfinishedTable['reason'], string> = {
  old_rows_kept: 'another transaction still keeps old rows. End it, or wait for it.',
  locked: 'another transaction kept the table locked. End it, or wait for it.',
  not_permitted: 'this role may not vacuum it. Use the role that owns the database.',
  not_confirmed: 'the server did not say that its old rows are gone. Vacuum it by hand with VACUUM (FULL).',
};

/** ADR 0012, "What purge does not remove". */
const NOT_REACHED_ON_SQLITE =
  'Not reached, and for you to see to: backups and copies of the file. What was sent to the LLM provider also stays, and so does the name of every entity that was not itself purged (ADR 0012, ADR 0049).';

/** ADR 0047, "What a purge on Postgres does not remove". */
const NOT_REACHED_ON_POSTGRES =
  "Not reached, and for you to see to: the write-ahead log until it is overwritten, its archives, standbys, backups, and the server's log. What was sent to the LLM provider also stays, and so does the name of every entity that was not itself purged (ADR 0047, ADR 0049).";

/**
 * Clears what a purge leaves in the database's files (ADR 0012 for SQLite, ADR 0047 for Postgres)
 * and says what a person should know. Run it once the store is closed. The exit code is 1 when a
 * table of a Postgres database may still hold purged text, or when the clearing failed.
 */
export async function clearAfterPurge(
  database: PurgedDatabase,
): Promise<{ readonly exitCode: number; readonly lines: readonly string[] }> {
  if (database.kind === 'sqlite') {
    const cleared = clearFreedPages(database.path);
    if (!cleared.ok) return { exitCode: 1, lines: [`${cleared.error.code}: ${cleared.error.message}`] };
    return {
      exitCode: 0,
      lines: [
        NOT_REACHED_ON_SQLITE,
        cleared.value.checkpointComplete
          ? 'Freed pages cleared.'
          : 'Freed pages cleared in the file, but another connection is reading, so the write-ahead log still holds old pages. Run the purge again when the server is stopped.',
      ],
    };
  }
  const cleared = await clearPurgedPostgresRows(database);
  if (!cleared.ok) {
    return {
      exitCode: 1,
      lines: [
        `${cleared.error.code}: ${cleared.error.message}`,
        "The purge is done, but its old text may still be in the database's files. To clear them, run the same purge again.",
      ],
    };
  }
  const { unfinished } = cleared.value;
  if (unfinished.length === 0) {
    return {
      exitCode: 0,
      lines: [
        "No old version of a purged row is left in the database's files or statistics. A text that another source also states stays with that source.",
        NOT_REACHED_ON_POSTGRES,
      ],
    };
  }
  return {
    exitCode: 1,
    lines: [
      'The purge is done, but its old text may still be in the files of these tables:',
      ...unfinished.map(({ table, reason }) => `  ${table}: ${WHAT_TO_DO[reason]}`),
      'Then run the same purge again to clear them.',
    ],
  };
}
