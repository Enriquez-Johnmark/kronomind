import pg from 'pg';
import { isPostgresSchemaName } from './is-postgres-schema-name.ts';

/** A schema of a Postgres database: the database's address and the schema's name. */
export type PostgresSchemaAddress = { readonly connectionString: string; readonly schema: string };

/**
 * Runs one piece of upkeep on a schema, on a connection of its own, and closes it. Throws for a
 * schema name that is not a plain identifier, since the work writes the name into SQL.
 */
export async function runOnPostgresConnection(
  { connectionString, schema }: PostgresSchemaAddress,
  work: (client: pg.Client) => Promise<void>,
): Promise<void> {
  if (!isPostgresSchemaName(schema)) throw new Error(`"${schema}" is not a plain schema name.`);
  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    await work(client);
  } finally {
    await client.end();
  }
}
