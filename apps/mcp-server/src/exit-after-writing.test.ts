import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const HELPER = join(import.meta.dirname, 'exit-after-writing.ts');
const LENGTH = 1_000_000;

/** Runs a child that writes LENGTH characters to standard error, a pipe, and then exits with 3. */
function runChild(script: string) {
  return spawnSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8' });
}

describe('exitAfterWriting', () => {
  it('ends the process only after its whole message has reached the pipe, with the given code', () => {
    const run = runChild(
      `import { exitAfterWriting } from ${JSON.stringify(HELPER)}; await exitAfterWriting(process.stderr, 'x'.repeat(${LENGTH}), 3);`,
    );

    expect(run.status).toBe(3);
    expect(run.stderr.length).toBe(LENGTH);
  });
});
