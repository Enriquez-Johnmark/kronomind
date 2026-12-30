import { randomUUID } from 'node:crypto';
import pg from 'pg';

/** A database of its own for one test, and what a test asks of it. */
export type ThrowawayPostgresDatabase = {
  readonly connectionString: string;
  /** Runs one statement on it, on a connection of its own. */
  readonly query: (text: string, values?: readonly unknown[]) => Promise<pg.QueryResult>;
  /** The tables, indexes and out-of-line tables whose files hold the text, as given or in lower case. */
  readonly findInFiles: (text: string) => Promise<readonly string[]>;
  /** Holds a transaction open that sees the database as it is now, and so keeps every row it sees. */
  readonly holdSnapshot: () => Promise<{ readonly release: () => Promise<void> }>;
  readonly drop: () => Promise<void>;
};

/** Every relation of the database whose file holds one of the forms given. Reading files needs a superuser. */
const RELATIONS_HOLDING = `
  WITH here AS (SELECT oid FROM pg_database WHERE datname = current_database()),
  data AS (
    SELECT 'base/' || here.oid || '/' || name AS path, split_part(split_part(name, '.', 1), '_', 1) AS node
    FROM here, pg_ls_dir('base/' || here.oid) AS name WHERE name ~ '^[0-9]'
  )
  SELECT DISTINCT coalesce(
    (SELECT c.relname FROM pg_class c WHERE pg_relation_filenode(c.oid)::text = data.node LIMIT 1),
    'a file of no table'
  ) AS name
  FROM data CROSS JOIN unnest($1::bytea[]) AS form
  WHERE position(form IN coalesce(pg_read_binary_file(path, true), ''::bytea)) > 0
  ORDER BY name`;

/**
 * Creates a database with the vector extension on the server a test database is on, for a test that
 * no other test may share: an open snapshot of another test would keep the rows a purge left
 * (FL-149). The role must be a superuser, as CI's is.
 */
export async function createThrowawayPostgresDatabase(
  serverConnectionString: string,
): Promise<ThrowawayPostgresDatabase> {
  const name = `throwaway_${randomUUID().replaceAll('-', '')}`;
  const url = new URL(serverConnectionString);
  url.pathname = `/${name}`;
  const connectionString = url.toString();
  const queryOn = async (address: string, text: string, values: readonly unknown[] = []) => {
    const client = new pg.Client({ connectionString: address });
    await client.connect();
    try {
      return await client.query(text, [...values]);
    } finally {
      await client.end();
    }
  };
  await queryOn(serverConnectionString, `CREATE DATABASE ${name}`);
  await queryOn(connectionString, 'CREATE EXTENSION vector');
  return {
    connectionString,
    query: (text, values) => queryOn(connectionString, text, values),
    findInFiles: async (text) => {
      // Pages still in memory are written first, so that the files show what the database holds.
      await queryOn(connectionString, 'CHECKPOINT');
      const forms = [Buffer.from(text), Buffer.from(text.toLowerCase())];
      const found = await queryOn(connectionString, RELATIONS_HOLDING, [forms]);
      return found.rows.map((row: { name: string }) => row.name);
    },
    holdSnapshot: async () => {
      const client = new pg.Client({ connectionString });
      await client.connect();
      await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
      // The snapshot is taken by the first query, not by BEGIN.
      await client.query('SELECT count(*) FROM pg_class');
      return {
        release: async () => {
          await client.query('COMMIT');
          await client.end();
        },
      };
    },
    drop: async () => {
      await queryOn(serverConnectionString, `DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    },
  };
}
