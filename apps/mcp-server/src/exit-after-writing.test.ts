import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { describe, expect, it } from 'vitest';

const HELPER = join(import.meta.dirname, 'exit-after-writing.ts');
const LENGTH = 1_000_000;
// The reader starts late, so that the pipe fills and an exit that did not wait would lose the
// rest; a reader as quick as spawnSync's never lets that happen (wait-for-writes.test.ts).
const READER_DELAY_MS = 300;

describe('exitAfterWriting', () => {
  it('ends the process only after its whole message has reached the pipe, with the given code', async () => {
    const child = spawn(process.execPath, [
      '--input-type=module',
      '-e',
      `import { exitAfterWriting } from ${JSON.stringify(HELPER)}; await exitAfterWriting(process.stderr, 'x'.repeat(${LENGTH}), 3);`,
    ]);
    const closed = new Promise<number | null>((resolve) => child.on('close', resolve));
    await delay(READER_DELAY_MS);
    let received = 0;
    child.stderr.on('data', (chunk: Buffer) => {
      received += chunk.length;
    });

    expect(await closed).toBe(3);
    expect(received).toBe(LENGTH);
  });
});
