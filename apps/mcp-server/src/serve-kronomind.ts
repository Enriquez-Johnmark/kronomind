import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { createKronomindServer, type RegisterTool, type ServerDeps } from './create-kronomind-server.ts';
import { waitForOutput } from './wait-for-output.ts';

/**
 * Serves the Kronomind server over stdio. When standard input closes, the host has gone: the
 * connection is torn down, the store is closed, and the process exits with code 0. Kept apart
 * from `main.ts` so that a test entry can serve the same server with other dependencies.
 */
export function serveKronomind(deps: ServerDeps, tools: readonly RegisterTool[]): void {
  const connection = serveStdio(() => createKronomindServer(deps, tools), {
    onerror: (error) => deps.log(`The MCP connection reported an error: ${error.message}`),
  });
  process.stdin.once('end', () => {
    void (async () => {
      await connection.close();
      await deps.store.close();
      // The last answers to the host may still be on their way through the pipe (Q-87).
      await waitForOutput();
      process.exit(0);
    })();
  });
}
