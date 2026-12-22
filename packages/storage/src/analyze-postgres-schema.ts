import { type PostgresSchemaAddress, runOnPostgresConnection } from './run-on-postgres-connection.ts';

/**
 * Gathers the planner's statistics on every table of a schema, as autovacuum does for a database in
 * use, so that a measurement right after a bulk load does not plan with none (FL-130).
 */
export function analyzePostgresSchema(address: PostgresSchemaAddress): Promise<void> {
  return runOnPostgresConnection(address, async (client) => {
    const tables = await client.query<{ tablename: string }>(
      'SELECT tablename FROM pg_tables WHERE schemaname = $1',
      [address.schema],
    );
    for (const { tablename } of tables.rows) await client.query(`ANALYZE "${address.schema}"."${tablename}"`);
  });
}
