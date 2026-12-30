import { join } from 'node:path';
import { customerSupportDomain, healthcareDomain, softwareDevelopmentDomain } from '@kronomind/adapters';
import { describe, expect, it } from 'vitest';
import { readApiConfiguration } from './read-api-configuration.ts';

const HOME = '/home/someone';
/** Not a key: a placeholder that the secret scan of the repository does not match. */
const TEST_KEY = ['test', 'key'].join('-');

describe('readApiConfiguration', () => {
  it('listens on 127.0.0.1:8787 by default, on the default database, under software development', () => {
    const configuration = readApiConfiguration({}, { homeDirectory: HOME });

    expect(configuration).toEqual({
      ok: true,
      value: {
        database: { kind: 'sqlite', path: join(HOME, '.kronomind', 'kronomind.db') },
        modelCacheDirectory: join(HOME, '.kronomind', 'models'),
        domain: softwareDevelopmentDomain,
        host: '127.0.0.1',
        port: 8787,
        anthropicApiKey: null,
      },
    });
  });

  it('takes the Anthropic key the MCP server reads, for the documents route alone', () => {
    const configuration = readApiConfiguration({ ANTHROPIC_API_KEY: TEST_KEY }, { homeDirectory: HOME });

    expect(configuration.ok && configuration.value.anthropicApiKey).toBe(TEST_KEY);
  });

  it('takes the host, the port, the database and the domain that are given', () => {
    const configuration = readApiConfiguration(
      {
        KRONOMIND_API_HOST: '0.0.0.0',
        KRONOMIND_API_PORT: '9000',
        KRONOMIND_DB: '/data/memory.db',
        KRONOMIND_DOMAIN: 'healthcare',
      },
      { homeDirectory: HOME },
    );

    expect(configuration.ok && [configuration.value.host, configuration.value.port]).toEqual([
      '0.0.0.0',
      9000,
    ]);
    expect(configuration.ok && configuration.value.database).toEqual({
      kind: 'sqlite',
      path: '/data/memory.db',
    });
    expect(configuration.ok && configuration.value.domain).toBe(healthcareDomain);
  });

  it('uses the Postgres database that KRONOMIND_POSTGRES_URL names, in the public schema unless one is given', () => {
    const plain = readApiConfiguration(
      { KRONOMIND_POSTGRES_URL: 'postgres://db.invalid/kronomind' },
      { homeDirectory: HOME },
    );
    const inSchema = readApiConfiguration(
      { KRONOMIND_POSTGRES_URL: 'postgres://db.invalid/kronomind', KRONOMIND_POSTGRES_SCHEMA: 'clinic_a' },
      { homeDirectory: HOME },
    );

    expect([plain, inSchema].map((result) => result.ok && result.value.database)).toEqual([
      { kind: 'postgres', connectionString: 'postgres://db.invalid/kronomind', schema: 'public' },
      { kind: 'postgres', connectionString: 'postgres://db.invalid/kronomind', schema: 'clinic_a' },
    ]);
  });

  it('refuses a SQLite file and a Postgres database at once, and a schema with no Postgres database', () => {
    const both = readApiConfiguration(
      { KRONOMIND_DB: '/data/memory.db', KRONOMIND_POSTGRES_URL: 'postgres://db.invalid/kronomind' },
      { homeDirectory: HOME },
    );
    const schemaAlone = readApiConfiguration(
      { KRONOMIND_POSTGRES_SCHEMA: 'clinic_a' },
      { homeDirectory: HOME },
    );

    expect([both, schemaAlone].map((result) => (result.ok ? null : result.error.code))).toEqual([
      'invalid_input',
      'invalid_input',
    ]);
  });

  it('refuses a port that is not a whole number from 1 to 65535, and an unknown domain', () => {
    const refused = ['0', '65536', 'eighty', '80.5'].map((port) =>
      readApiConfiguration({ KRONOMIND_API_PORT: port }, { homeDirectory: HOME }),
    );
    const domain = readApiConfiguration({ KRONOMIND_DOMAIN: 'cardiology' }, { homeDirectory: HOME });

    expect([...refused, domain].map((result) => (result.ok ? null : result.error.code))).toEqual([
      'invalid_input',
      'invalid_input',
      'invalid_input',
      'invalid_input',
      'invalid_input',
    ]);
    expect(domain.ok ? '' : domain.error.message).toContain('customer_support');
  });

  it('runs under the customer support domain when KRONOMIND_DOMAIN names it', () => {
    const configuration = readApiConfiguration(
      { KRONOMIND_DOMAIN: 'customer_support' },
      { homeDirectory: HOME },
    );

    expect(configuration.ok && configuration.value.domain).toBe(customerSupportDomain);
  });
});
