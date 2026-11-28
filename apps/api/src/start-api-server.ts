import { Server } from 'node:http';
import { serve } from '@hono/node-server';

/**
 * The Node.js server's limits, set explicitly: their defaults differ between Node.js versions,
 * and between the documentation and the runtime (docs/research/technical/http-and-identity.md,
 * findings 1 and 2). Short enough that a slow client cannot hold a connection open.
 */
const LIMITS = {
  headersTimeout: 20_000,
  requestTimeout: 30_000,
  keepAliveTimeout: 5_000,
  maxHeadersCount: 100,
} as const;

/** A running API server: the port it listens on, its limits, and how to close it. */
export type StartedApiServer = {
  readonly port: number;
  readonly limits: typeof LIMITS;
  readonly close: () => Promise<void>;
};

/**
 * Serves an app's `fetch`, such as a Hono app's, on a host and port with Node.js, through `@hono/node-server`, and resolves
 * once it listens. Port 0 lets the system choose one. Closing stops new connections, then ends
 * the ones still open, in that order (Node.js http documentation).
 */
export function startApiServer(
  app: { readonly fetch: Parameters<typeof serve>[0]['fetch'] },
  where: { readonly host: string; readonly port: number },
): Promise<StartedApiServer> {
  return new Promise((resolve, reject) => {
    const started = serve(
      {
        fetch: app.fetch,
        hostname: where.host,
        port: where.port,
        serverOptions: {
          headersTimeout: LIMITS.headersTimeout,
          requestTimeout: LIMITS.requestTimeout,
          keepAliveTimeout: LIMITS.keepAliveTimeout,
        },
      },
      (info) => {
        // serve() can also make an HTTP/2 server; without `createServer` options it makes this one.
        const server = started;
        if (!(server instanceof Server)) {
          reject(new Error('The API server is not a Node.js HTTP/1 server.'));
          return;
        }
        server.maxHeadersCount = LIMITS.maxHeadersCount;
        resolve({
          port: info.port,
          limits: LIMITS,
          close: () =>
            new Promise<void>((closed) => {
              server.close(() => closed());
              server.closeAllConnections();
            }),
        });
      },
    );
    started.once('error', reject);
  });
}
