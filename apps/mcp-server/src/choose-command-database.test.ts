import { describe, expect, it } from 'vitest';
import { chooseCommandDatabase } from './choose-command-database.ts';
import type { Command } from './read-command.ts';

const POSTGRES = { KRONOMIND_POSTGRES_URL: 'postgres://db.invalid/kronomind' };

describe('chooseCommandDatabase', () => {
  it('opens SQLite for every command when no Postgres database is named', () => {
    const commands: Command[] = [{ kind: 'serve' }, { kind: 'list_callers' }, { kind: 'maintenance' }];

    const chosen = commands.map((command) => chooseCommandDatabase(command, {}));

    expect(chosen.map((result) => result.ok && result.value.kind)).toEqual(['sqlite', 'sqlite', 'sqlite']);
  });

  it('opens Postgres for the commands that serve the HTTP API, in the public schema unless one is given', () => {
    const commands: Command[] = [
      { kind: 'list_callers' },
      { kind: 'list_reads', callerId: null, factId: null, readFrom: null, readUntil: null, limit: 50 },
      { kind: 'list_proposals' },
      { kind: 'list_annotations', factId: 'f-1' },
      { kind: 'list_sources', factId: 'f-1' },
      { kind: 'purge', sourceId: 's-1', reason: 'erasure_requested' },
    ];

    const chosen = commands.map((command) => chooseCommandDatabase(command, POSTGRES));
    const inSchema = chooseCommandDatabase(
      { kind: 'list_callers' },
      { ...POSTGRES, KRONOMIND_POSTGRES_SCHEMA: 'clinic_a' },
    );

    expect(chosen.map((result) => result.ok && result.value)).toEqual(
      commands.map(() => ({
        kind: 'postgres',
        connectionString: POSTGRES.KRONOMIND_POSTGRES_URL,
        schema: 'public',
      })),
    );
    expect(inSchema.ok && inSchema.value).toEqual({
      kind: 'postgres',
      connectionString: POSTGRES.KRONOMIND_POSTGRES_URL,
      schema: 'clinic_a',
    });
  });

  it('refuses a Postgres database for the MCP server, its hooks, maintenance and the import, which run on SQLite only', () => {
    const commands: Command[] = [
      { kind: 'serve' },
      { kind: 'recall_hook' },
      { kind: 'maintenance' },
      { kind: 'import_fhir', path: 'records.json', labelSystem: null },
    ];

    const chosen = commands.map((command) => chooseCommandDatabase(command, POSTGRES));

    expect(chosen.map((result) => (result.ok ? null : result.error.code))).toEqual(
      commands.map(() => 'invalid_input'),
    );
  });
});
