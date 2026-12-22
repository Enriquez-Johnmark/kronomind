import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/** A migration file name: a four-digit number, an underscore and a name. */
const MIGRATION_FILE = /^(\d{4})_([a-z0-9_]+)\.sql$/;

/** One migration file, read with its checksum. */
export type MigrationFile = {
  readonly number: number;
  readonly name: string;
  readonly fileName: string;
  readonly sql: string;
  readonly sha256: string;
};

/** One migration a database records as applied. */
export type AppliedMigration = { readonly number: number; readonly name: string; readonly sha256: string };

/** Reads the migration files of a directory, in number order. Throws on a name it cannot read. */
export function readMigrationFiles(directory: string): MigrationFile[] {
  const files: MigrationFile[] = [];
  for (const fileName of readdirSync(directory).filter((entry) => entry.endsWith('.sql'))) {
    const match = MIGRATION_FILE.exec(fileName);
    const [, digits, name] = match ?? [];
    if (digits === undefined || name === undefined) {
      throw new Error(`The migration file ${fileName} is not named like 0001_initial.sql.`);
    }
    const bytes = readFileSync(join(directory, fileName));
    files.push({
      number: Number(digits),
      name,
      fileName,
      sql: bytes.toString('utf8'),
      sha256: createHash('sha256').update(bytes).digest('hex'),
    });
  }
  files.sort((first, second) => first.number - second.number);
  const repeated = files.find((file, index) => files[index + 1]?.number === file.number);
  if (repeated !== undefined) throw new Error(`Two migration files have the number ${repeated.number}.`);
  return files;
}

/** Names what is wrong between the recorded migrations and the files, or returns null. */
export function findHistoryMismatch(
  applied: readonly AppliedMigration[],
  files: readonly MigrationFile[],
): string | null {
  for (const recorded of applied) {
    const label = `${String(recorded.number).padStart(4, '0')}_${recorded.name}`;
    const file = files.find((candidate) => candidate.number === recorded.number);
    if (file === undefined) {
      return `This database records the migration ${label}, which this version of Kronomind does not have. It was written by a newer version, or the migration file is missing.`;
    }
    if (file.sha256 !== recorded.sha256) {
      return `The migration ${label} was changed after it was applied to this database. A released migration is never edited: restore the file, and fix a mistake with a new migration.`;
    }
  }
  return null;
}
