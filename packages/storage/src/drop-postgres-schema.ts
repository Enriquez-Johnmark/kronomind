import { type PostgresSchemaAddress, runOnPostgresConnection } from './run-on-postgres-connection.ts';

/** Drops a schema and everything in it, for a test or a measurement that made it (FL-130). */
export function dropPostgresSchema(address: PostgresSchemaAddress): Promise<void> {
  return runOnPostgresConnection(address, async (client) => {
    await client.query(`DROP SCHEMA IF EXISTS "${address.schema}" CASCADE`);
  });
}
