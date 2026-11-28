import { join } from 'node:path';
import { healthcareDomain } from '@kronomind/adapters';
import { softwareDevelopmentDomain } from '@kronomind/graph-rag';
import { describe, expect, it } from 'vitest';
import { readApiConfiguration } from './read-api-configuration.ts';

const HOME = '/home/someone';

describe('readApiConfiguration', () => {
  it('listens on 127.0.0.1:8787 by default, on the default database, under software development', () => {
    const configuration = readApiConfiguration({}, { homeDirectory: HOME });

    expect(configuration).toEqual({
      ok: true,
      value: {
        databasePath: join(HOME, '.kronomind', 'kronomind.db'),
        modelCacheDirectory: join(HOME, '.kronomind', 'models'),
        domain: softwareDevelopmentDomain,
        host: '127.0.0.1',
        port: 8787,
      },
    });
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
    expect(configuration.ok && configuration.value.databasePath).toBe('/data/memory.db');
    expect(configuration.ok && configuration.value.domain).toBe(healthcareDomain);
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
  });
});
