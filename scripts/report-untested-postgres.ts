/**
 * Vitest's global setup for `pnpm check`: says once, before the tests run, that the Postgres store
 * is not tested when no database is given for it (ADR 0039, 6). Its tests are then skipped.
 */
export default function reportUntestedPostgres(): void {
  if (process.env.KRONOMIND_TEST_POSTGRES_URL) return;
  console.warn(
    'The Postgres store is not tested: KRONOMIND_TEST_POSTGRES_URL names no database. CI tests it on Linux.',
  );
}
