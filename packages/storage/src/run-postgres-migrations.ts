import { err, ok, type Result, type Timestamp } from '@kronomind/core';
import type pg from 'pg';
import { type AppliedMigration, findHistoryMismatch, readMigrationFiles } from './read-migration-files.ts';

/**
 * Brings a Postgres schema up to date on one client whose search path starts with the schema:
 * creates the schema if it is new, applies the migration files it has not recorded, in number
 * order, each in its own transaction, and records each in `schema_migration`. A session lock on
 * the schema's name is held throughout, so that two stores opening one new schema at once apply
 * each file once. It applies nothing and returns `storage_failed` when a recorded migration has
 * no file or its file was changed.
 */
export async function runPostgresMigrations(parts: {
  readonly client: pg.PoolClient;
  readonly schema: string;
  readonly directory: string;
  readonly now: Timestamp;
}): Promise<Result<{ readonly applied: readonly string[] }>> {
  const { client, schema, directory, now } = parts;
  let current = 'reading the migrations';
  const lockKey = `kronomind.migrations.${schema}`;
  await client.query('SELECT pg_advisory_lock(hashtextextended($1, 0))', [lockKey]);
  try {
    const files = readMigrationFiles(directory);
    current = 'preparing the schema';
    // The name was checked to be a plain identifier before the store was opened.
    await client.query(`CREATE SCHEMA IF NOT EXISTS "${schema}"`);
    await client.query(`CREATE TABLE IF NOT EXISTS schema_migration (
      number      integer PRIMARY KEY,
      name        text NOT NULL,
      sha256      text NOT NULL,
      applied_at  timestamptz NOT NULL
    )`);
    const applied = (
      await client.query<AppliedMigration>(
        'SELECT number, name, sha256 FROM schema_migration ORDER BY number',
      )
    ).rows;
    const mismatch = findHistoryMismatch(applied, files);
    if (mismatch !== null) return err('storage_failed', mismatch);

    const appliedNumbers = new Set(applied.map((recorded) => recorded.number));
    const newlyApplied: string[] = [];
    for (const file of files.filter((candidate) => !appliedNumbers.has(candidate.number))) {
      current = `applying the migration ${file.fileName}`;
      await client.query('BEGIN');
      try {
        await client.query(file.sql);
        await client.query(
          'INSERT INTO schema_migration (number, name, sha256, applied_at) VALUES ($1, $2, $3, $4::timestamptz)',
          [file.number, file.name, file.sha256, now],
        );
        await client.query('COMMIT');
      } catch (cause) {
        await client.query('ROLLBACK');
        throw cause;
      }
      newlyApplied.push(file.fileName);
    }
    return ok({ applied: newlyApplied });
  } catch (cause) {
    const reason = cause instanceof Error ? cause.message : String(cause);
    return err('storage_failed', `The database could not be brought up to date while ${current}. ${reason}`, {
      cause,
    });
  } finally {
    await client.query('SELECT pg_advisory_unlock(hashtextextended($1, 0))', [lockKey]);
  }
}
