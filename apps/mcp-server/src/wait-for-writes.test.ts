import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { describe, expect, it } from 'vitest';

const HELPER = join(import.meta.dirname, 'wait-for-writes.ts');
const CHUNKS = 10;
const CHUNK_LENGTH = 100_000;
// The reader starts late, as a slow host would, so the pipe fills and the child's later writes
// wait in its own memory. A reader as quick as spawnSync's empties the pipe before it fills, and
// then no output is lost with or without the wait (seen on Linux on 2026-11-28).
const READER_DELAY_MS = 300;

/** Runs a child that writes CHUNKS chunks to standard output, a pipe, waits for them, and exits with 3. */
async function runChild(): Promise<{ readonly code: number | null; readonly received: number }> {
  const script = [
    `import { waitForWrites } from ${JSON.stringify(HELPER)};`,
    `for (let index = 0; index < ${CHUNKS}; index++) process.stdout.write('x'.repeat(${CHUNK_LENGTH}));`,
    'await waitForWrites(process.stdout);',
    'process.exit(3);',
  ].join('\n');
  const child = spawn(process.execPath, ['--input-type=module', '-e', script]);
  const closed = new Promise<number | null>((resolve) => child.on('close', resolve));
  await delay(READER_DELAY_MS);
  let received = 0;
  child.stdout.on('data', (chunk: Buffer) => {
    received += chunk.length;
  });
  const code = await closed;
  return { code, received };
}

describe('waitForWrites', () => {
  it('resolves only after every earlier write has reached the pipe, so an exit then loses nothing', async () => {
    const run = await runChild();

    expect(run.code).toBe(3);
    expect(run.received).toBe(CHUNKS * CHUNK_LENGTH);
  });
});
