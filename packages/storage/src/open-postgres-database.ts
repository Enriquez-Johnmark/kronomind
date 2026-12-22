import { join } from 'node:path';
import { err, ok, type Result, toTimestamp } from '@kronomind/core';
import pg from 'pg';
import { describeEmbeddingModelMismatch, type EmbeddingModel } from './embedding-model.ts';
import { createPostgresTypes, sessionOptions } from './postgres-types.ts';
import { runPostgresMigrations } from './run-postgres-migrations.ts';

const MIGRATIONS_DIRECTORY = join(import.meta.dirname, '..', 'migrations-postgres');

/** A schema name the store accepts: it is written into SQL, so it must be a plain identifier. */
const SCHEMA_NAME = /^[a-z_][a-z0-9_]{0,62}$/u;

export type PostgresDatabaseOptions = {
  /** The database's address. The user and the password may come from `PGUSER` and `PGPASSWORD`. */
  readonly connectionString: string;
  /** The schema the store works in, created if it does not exist (ADR 0039, 5). */
  readonly schema: string;
  /** The name of the embedding model whose vectors this schema holds. */
  readonly embeddingModel: string;
  /** The size of that model's vectors. */
  readonly embeddingDimensions: number;
};

/** An open Postgres database: one pool whose every connection works in the store's schema. */
export type PostgresDatabase = {
  readonly pool: pg.Pool;
  /** The migration files this opening applied, in order. */
  readonly applied: readonly string[];
  readonly close: () => Promise<void>;
};

/**
 * Opens a pool on a schema of a Postgres database, brings the schema up to date, and checks that
 * its vectors are of the given model. Returns `invalid_input` for a schema name that is not a
 * plain identifier, `embedding_model_mismatch` for another model, and `storage_failed` when the
 * database cannot be reached or its migration history does not match this version.
 */
export async function openPostgresDatabase(
  options: PostgresDatabaseOptions,
): Promise<Result<PostgresDatabase>> {
  const { schema } = options;
  if (!SCHEMA_NAME.test(schema)) {
    return err(
      'invalid_input',
      'The schema name must be lower-case letters, digits and underscores, starting with a letter or underscore.',
    );
  }
  const pool = new pg.Pool({
    connectionString: options.connectionString,
    options: sessionOptions(schema),
    types: createPostgresTypes(),
  });
  // node-postgres reports an error on an idle connection through this event; without a listener
  // it would end the process (https://node-postgres.com/features/pooling).
  pool.on('error', () => {});
  const close = () => pool.end();
  let client: pg.PoolClient;
  try {
    client = await pool.connect();
  } catch (cause) {
    await close();
    const reason = cause instanceof Error ? cause.message : String(cause);
    return err('storage_failed', `The Postgres database could not be reached. ${reason}`, { cause });
  }
  try {
    // The one time not taken from a caller's clock, as in SQLite: when the schema was brought up to date.
    const migrated = await runPostgresMigrations({
      client,
      schema,
      directory: MIGRATIONS_DIRECTORY,
      now: toTimestamp(new Date()),
    });
    if (!migrated.ok) {
      client.release();
      await close();
      return migrated;
    }
    const held = (await client.query<EmbeddingModel>('SELECT DISTINCT model, dimensions FROM fact_embedding'))
      .rows;
    client.release();
    const mismatch = describeEmbeddingModelMismatch(held, {
      model: options.embeddingModel,
      dimensions: options.embeddingDimensions,
    });
    if (mismatch !== null) {
      await close();
      return mismatch;
    }
    return ok({ pool, applied: migrated.value.applied, close });
  } catch (cause) {
    client.release();
    await close();
    const reason = cause instanceof Error ? cause.message : String(cause);
    return err('storage_failed', `The Postgres database could not be prepared. ${reason}`, { cause });
  }
}
