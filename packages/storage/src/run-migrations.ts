import { err, ok, type Result, type Timestamp } from '@kronomind/core';
import type { Database } from 'better-sqlite3';
import { type AppliedMigration, findHistoryMismatch, readMigrationFiles } from './read-migration-files.ts';

/**
 * Brings a database up to date: applies the migration files that it has not recorded, in
 * number order, each in its own transaction, and records each in `schema_migration`. A file
 * that another process applied in the meantime is skipped, so several processes may open one
 * new database at once. It
 * applies nothing and returns `storage_failed` when a recorded migration has no file or its
 * file was changed. If a migration fails, its transaction is rolled back and later files are
 * not applied.
 */
export function runMigrations(parts: {
  readonly db: Database;
  readonly directory: string;
  readonly now: Timestamp;
}): Result<{ readonly applied: readonly string[] }> {
  const { db, directory, now } = parts;
  let current = 'reading the migrations';
  try {
    const files = readMigrationFiles(directory);
    db.exec(`CREATE TABLE IF NOT EXISTS schema_migration (
      number      INTEGER PRIMARY KEY,
      name        TEXT NOT NULL,
      sha256      TEXT NOT NULL,
      applied_at  TEXT NOT NULL
    ) STRICT`);
    const applied = db
      .prepare<[], AppliedMigration>('SELECT number, name, sha256 FROM schema_migration ORDER BY number')
      .all();
    const mismatch = findHistoryMismatch(applied, files);
    if (mismatch !== null) return err('storage_failed', mismatch);

    const recordMigration = db.prepare(
      'INSERT INTO schema_migration (number, name, sha256, applied_at) VALUES (?, ?, ?, ?)',
    );
    const isRecorded = db.prepare<[number], { number: number }>(
      'SELECT number FROM schema_migration WHERE number = ?',
    );
    const appliedNumbers = new Set(applied.map((recorded) => recorded.number));
    const newlyApplied: string[] = [];
    for (const file of files.filter((candidate) => !appliedNumbers.has(candidate.number))) {
      current = `applying the migration ${file.fileName}`;
      // Another process opening the same new file may have applied it since the list above was
      // read (FL-086). An immediate transaction takes the write lock before the check, so the
      // check and the migration see the same database.
      const wasApplied = db
        .transaction(() => {
          if (isRecorded.get(file.number) !== undefined) return false;
          db.exec(file.sql);
          recordMigration.run(file.number, file.name, file.sha256, now);
          return true;
        })
        .immediate();
      if (wasApplied) newlyApplied.push(file.fileName);
    }
    return ok({ applied: newlyApplied });
  } catch (cause) {
    const reason = cause instanceof Error ? cause.message : String(cause);
    return err('storage_failed', `The database could not be brought up to date while ${current}. ${reason}`, {
      cause,
    });
  }
}
