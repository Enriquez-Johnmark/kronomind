import { waitForWrites } from './wait-for-writes.ts';

/**
 * Resolves once standard output and standard error have both handed on what was written. Each
 * entry point waits for it before `process.exit()`, since a write to a pipe can still be on its
 * way when the process ends (Q-87).
 */
export async function waitForOutput(): Promise<void> {
  await Promise.all([waitForWrites(process.stdout), waitForWrites(process.stderr)]);
}
