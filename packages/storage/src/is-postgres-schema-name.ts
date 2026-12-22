/** A schema name the store accepts: it is written into SQL, so it must be a plain identifier. */
const SCHEMA_NAME = /^[a-z_][a-z0-9_]{0,62}$/u;

/** Whether a schema name is a plain lower-case identifier, which may be written into SQL as it is. */
export function isPostgresSchemaName(name: string): boolean {
  return SCHEMA_NAME.test(name);
}
