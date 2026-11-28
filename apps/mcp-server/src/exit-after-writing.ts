/**
 * Writes a last message to a stream and then ends the process with the given code, once the
 * message has been handed on. On POSIX a write to a pipe is asynchronous, so a write followed
 * at once by `process.exit()` can be lost: Node.js documents this in "A note on process I/O"
 * (nodejs.org/api/process.html, read 2026-11-28). The write's callback runs "once the data has
 * been fully handled" (nodejs.org/api/stream.html). On Linux on 2026-11-28, a write of 1,000,000
 * characters to a pipe followed by `process.exit()` delivered 65,536 of them; through this, all.
 */
export async function exitAfterWriting(
  stream: NodeJS.WritableStream,
  message: string,
  code: number,
): Promise<never> {
  await new Promise<void>((resolve) => {
    stream.write(message, () => resolve());
  });
  process.exit(code);
}
