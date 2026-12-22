import { join } from 'node:path';
import { healthcareDomain, softwareDevelopmentDomain } from '@kronomind/adapters';
import { type Domain, err, ok, type Result } from '@kronomind/core';
import { z } from 'zod';

/** Where the API's memory is: a SQLite file, or a schema of a Postgres database (ADR 0039). */
export type ApiDatabase =
  | { readonly kind: 'sqlite'; readonly path: string }
  | { readonly kind: 'postgres'; readonly connectionString: string; readonly schema: string };

/** What the API needs from its environment. The namespace is not here: each request names its own. */
export type ApiConfiguration = {
  readonly database: ApiDatabase;
  readonly modelCacheDirectory: string;
  readonly domain: Domain;
  readonly host: string;
  readonly port: number;
  /** ADR 0043: the key of the documents route's LLM calls, or null; every other route works without it. */
  readonly anthropicApiKey: string | null;
};

/** The domains the API can run under, by name; the first is the default. */
const KNOWN_DOMAINS: readonly [Domain, ...Domain[]] = [softwareDevelopmentDomain, healthcareDomain];

const DEFAULT_HOST = '127.0.0.1';
const DEFAULT_PORT = 8787;

/** A variable that is set but empty counts as not set, as it does in most shells. */
const optionalText = z.preprocess((value) => (value === '' ? undefined : value), z.string().optional());

const EnvironmentSchema = z.object({
  KRONOMIND_DB: optionalText,
  KRONOMIND_POSTGRES_URL: optionalText,
  KRONOMIND_POSTGRES_SCHEMA: optionalText,
  KRONOMIND_DOMAIN: optionalText,
  KRONOMIND_API_HOST: optionalText,
  ANTHROPIC_API_KEY: optionalText,
  KRONOMIND_API_PORT: z.preprocess(
    (value) => (value === '' || value === undefined ? undefined : Number(value)),
    z.number().int().min(1).max(65535).optional(),
  ),
});

/**
 * Reads the API's configuration from the given environment variables. It listens on
 * `127.0.0.1:8787` unless `KRONOMIND_API_HOST` and `KRONOMIND_API_PORT` say otherwise, so that
 * it is reachable from the same machine only until someone chooses more (FL-107). The domain is
 * read as the MCP server reads it. The memory is the SQLite file of `KRONOMIND_DB`, as for the MCP
 * server, or the Postgres database of `KRONOMIND_POSTGRES_URL` (FL-129), never both. The
 * Anthropic key is `ANTHROPIC_API_KEY`, as for the MCP server. Pure: the caller passes the home directory.
 */
export function readApiConfiguration(
  environment: Readonly<Record<string, string | undefined>>,
  directories: { readonly homeDirectory: string },
): Result<ApiConfiguration> {
  const parsed = EnvironmentSchema.safeParse(environment);
  if (!parsed.success) return err('invalid_input', z.prettifyError(parsed.error));
  const { KRONOMIND_DB, KRONOMIND_DOMAIN, KRONOMIND_API_HOST, KRONOMIND_API_PORT } = parsed.data;
  const { KRONOMIND_POSTGRES_URL, KRONOMIND_POSTGRES_SCHEMA } = parsed.data;
  if (KRONOMIND_DB !== undefined && KRONOMIND_POSTGRES_URL !== undefined) {
    return err(
      'invalid_input',
      'Set KRONOMIND_DB for a SQLite file or KRONOMIND_POSTGRES_URL for Postgres, not both.',
    );
  }
  if (KRONOMIND_POSTGRES_SCHEMA !== undefined && KRONOMIND_POSTGRES_URL === undefined) {
    return err(
      'invalid_input',
      'KRONOMIND_POSTGRES_SCHEMA names a schema of the database in KRONOMIND_POSTGRES_URL, which is not set.',
    );
  }
  const domain =
    KRONOMIND_DOMAIN === undefined
      ? KNOWN_DOMAINS[0]
      : KNOWN_DOMAINS.find((known) => known.name === KRONOMIND_DOMAIN);
  if (domain === undefined) {
    const names = KNOWN_DOMAINS.map((known) => known.name).join(', ');
    return err(
      'invalid_input',
      `KRONOMIND_DOMAIN "${KRONOMIND_DOMAIN}" is not a known domain. Use one of: ${names}.`,
    );
  }
  const kronomindDirectory = join(directories.homeDirectory, '.kronomind');
  const database: ApiDatabase =
    KRONOMIND_POSTGRES_URL === undefined
      ? { kind: 'sqlite', path: KRONOMIND_DB ?? join(kronomindDirectory, 'kronomind.db') }
      : {
          kind: 'postgres',
          connectionString: KRONOMIND_POSTGRES_URL,
          schema: KRONOMIND_POSTGRES_SCHEMA ?? 'public',
        };
  return ok({
    database,
    modelCacheDirectory: join(kronomindDirectory, 'models'),
    domain,
    host: KRONOMIND_API_HOST ?? DEFAULT_HOST,
    port: KRONOMIND_API_PORT ?? DEFAULT_PORT,
    anthropicApiKey: parsed.data.ANTHROPIC_API_KEY ?? null,
  });
}
