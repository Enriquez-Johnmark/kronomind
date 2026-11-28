import { describe, expect, it } from 'vitest';
import { Hono } from 'hono';
import { startApiServer } from './start-api-server.ts';

describe('startApiServer', () => {
  it('serves the app on a real port, with explicit limits, and closes cleanly', async () => {
    const app = new Hono();
    app.get('/ping', (c) => c.text('pong'));

    const started = await startApiServer(app, { host: '127.0.0.1', port: 0 });
    const response = await fetch(`http://127.0.0.1:${started.port}/ping`);
    const text = await response.text();
    await started.close();

    expect([response.status, text]).toEqual([200, 'pong']);
    expect(started.limits).toEqual({
      headersTimeout: 20_000,
      requestTimeout: 30_000,
      keepAliveTimeout: 5_000,
      maxHeadersCount: 100,
    });
    await expect(fetch(`http://127.0.0.1:${started.port}/ping`)).rejects.toThrow();
  });
});
