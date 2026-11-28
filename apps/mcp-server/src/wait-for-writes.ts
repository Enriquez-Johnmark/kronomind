/**
 * Resolves once everything written to the stream so far has been handed on, so that a
 * `process.exit()` after it loses no output (Q-87). On POSIX a write to a pipe is asynchronous
 * ("A note on process I/O", nodejs.org/api/process.html, read 2026-11-28), and a write's
 * callback runs once its data "has been fully handled" (nodejs.org/api/stream.html); writes are
 * handled in order, so an empty write's callback runs after every earlier one. On Linux with
 * Node.js 22 on 2026-11-28, ten writes of 100,000 characters to a pipe followed by
 * `process.exit()` delivered 65,536 characters; with this in between, all 1,000,000.
 *
 * The caller exits itself, so that TypeScript still sees the exit as the end of the branch.
 */
export function waitForWrites(stream: NodeJS.WritableStream): Promise<void> {
  return new Promise((resolve) => {
    stream.write('', () => resolve());
  });
}
