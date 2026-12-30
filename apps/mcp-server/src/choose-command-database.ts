import { err, ok, type Result } from '@kronomind/core';
import type { Command } from './read-command.ts';

/** A schema of a Postgres database, and how to reach it. */
export type PostgresDatabase = {
  readonly kind: 'postgres';
  readonly connectionString: string;
  readonly schema: string;
};

/** Where a command's memory is: the SQLite file of the configuration, or a schema of a Postgres database. */
export type CommandDatabase = { readonly kind: 'sqlite' } | PostgresDatabase;

/**
 * The commands a person runs for the HTTP API, which may run on Postgres as the API does (FL-129):
 * its callers, its read log, its proposals, its annotations and purge (FL-149). Without them, an
 * API on Postgres would have no way to get a caller, or to have a text removed.
 */
const COMMANDS_OF_THE_API: ReadonlySet<Command['kind']> = new Set([
  'add_caller',
  'add_caller_token',
  'revoke_caller',
  'revoke_caller_token',
  'list_callers',
  'list_reads',
  'list_proposals',
  'approve_proposal',
  'reject_proposal',
  'add_annotation',
  'list_annotations',
  'list_sources',
  'purge',
  'purge_entity',
]);

/**
 * Chooses the database a command opens. `KRONOMIND_POSTGRES_URL`, with `KRONOMIND_POSTGRES_SCHEMA`,
 * names the API's Postgres database; only the commands of the API may use it. The MCP server, its
 * hooks, maintenance and the import run on SQLite only (ADR 0039), and are refused it.
 */
export function chooseCommandDatabase(
  command: Command,
  environment: Readonly<Record<string, string | undefined>>,
): Result<CommandDatabase> {
  const connectionString = environment.KRONOMIND_POSTGRES_URL || undefined;
  if (connectionString === undefined) return ok({ kind: 'sqlite' });
  if (!COMMANDS_OF_THE_API.has(command.kind)) {
    return err(
      'invalid_input',
      'KRONOMIND_POSTGRES_URL is for the HTTP API and its callers, reads, proposals, annotations and purge commands. The MCP server, its hooks, maintenance and the import run on SQLite: unset it.',
    );
  }
  return ok({
    kind: 'postgres',
    connectionString,
    schema: environment.KRONOMIND_POSTGRES_SCHEMA || 'public',
  });
}
