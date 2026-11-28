import { waitForWrites } from './wait-for-writes.ts';

/**
 * Writes a last message to a stream and then ends the process with the given code, once the
 * message has been handed on, so that a pipe receives all of it (Q-87, `waitForWrites`).
 */
export async function exitAfterWriting(
  stream: NodeJS.WritableStream,
  message: string,
  code: number,
): Promise<never> {
  stream.write(message);
  await waitForWrites(stream);
  process.exit(code);
}
