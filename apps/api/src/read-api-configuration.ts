import { join } from 'node:path';
import { healthcareDomain } from '@kronomind/adapters';
import { type Domain, err, ok, type Result } from '@kronomind/core';
import { softwareDevelopmentDomain } from '@kronomind/graph-rag';
import { z } from 'zod';

/** What the API needs from its environment. The namespace is not here: each request names its own. */
export type ApiConfiguration = {
  readonly databasePath: string;
  readonly modelCacheDirectory: string;
  readonly domain: Domain;
  readonly host: string;
  readonly port: number;
};

/** The domains the API can run under, by name; the first is the default. */
const KNOWN_DOMAINS: readonly [Domain, ...Domain[]] = [softwareDevelopmentDomain, healthcareDomain];

const DEFAULT_HOST = '127.0.0.1';
const DEFAULT_PORT = 8787;

/** A variable that is set but empty counts as not set, as it does in most shells. */
const optionalText = z.preprocess((value) => (value === '' ? undefined : value), z.string().optional());

const EnvironmentSchema = z.object({
  KRONOMIND_DB: optionalText,
  KRONOMIND_DOMAIN: optionalText,
  KRONOMIND_API_HOST: optionalText,
  KRONOMIND_API_PORT: z.preprocess(
    (value) => (value === '' || value === undefined ? undefined : Number(value)),
    z.number().int().min(1).max(65535).optional(),
  ),
});

/**
 * Reads the API's configuration from the given environment variables. It listens on
 * `127.0.0.1:8787` unless `KRONOMIND_API_HOST` and `KRONOMIND_API_PORT` say otherwise, so that
 * it is reachable from the same machine only until someone chooses more (FL-107). The database
 * and the domain are read as the MCP server reads them. Pure: the caller passes the home directory.
 */
export function readApiConfiguration(
  environment: Readonly<Record<string, string | undefined>>,
  directories: { readonly homeDirectory: string },
): Result<ApiConfiguration> {
  const parsed = EnvironmentSchema.safeParse(environment);
  if (!parsed.success) return err('invalid_input', z.prettifyError(parsed.error));
  const { KRONOMIND_DB, KRONOMIND_DOMAIN, KRONOMIND_API_HOST, KRONOMIND_API_PORT } = parsed.data;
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
  return ok({
    databasePath: KRONOMIND_DB ?? join(kronomindDirectory, 'kronomind.db'),
    modelCacheDirectory: join(kronomindDirectory, 'models'),
    domain,
    host: KRONOMIND_API_HOST ?? DEFAULT_HOST,
    port: KRONOMIND_API_PORT ?? DEFAULT_PORT,
  });
}
