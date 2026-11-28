# The HTTP layer and caller identity

Accessed: 2026-11-28.

## Question

What should serve Kronomind's HTTP API ([EPIC-15](../../roadmap/epics/EPIC-15.md)), and how should a caller prove who they are? The workspace runs TypeScript directly on Node.js `^22.18.0 || >=24`, with CI on Node 22 and 26.

Confidence labels: **confirmed** (read in the official documentation or registry, or run locally), **likely**, **unverified**. "Ran" means run on Node v22.23.5 in a cloud session; nothing was run on Node 24 or 26. The research was done by an agent; the registry facts of rows 4 and 5 and the `timingSafeEqual` rule of row 7 were checked again from the same session.

## Findings

| # | Finding | Source | Confidence |
|---|---|---|---|
| 1 | `http.createServer` takes `headersTimeout` (60000), `requestTimeout` (300000), `maxHeaderSize` (16384 bytes), `keepAliveTimeout` and `requireHostHeader` among its options. When either timeout runs out the server answers 408 without calling the listener; both "must be set to a non-zero value" against denial of service with no reverse proxy. | [Node.js http (v26.13.1)](https://nodejs.org/api/http.html), [v22](https://nodejs.org/docs/latest-v22.x/api/http.html) | confirmed |
| 2 | Defaults differ between versions and between documents and runtime: `maxHeadersCount` is 2000 in the v22 documents, 1000 in the v26 documents, and `null` read on 22.23.5; `keepAliveTimeout` is 65000 in the v26 documents and 5000 read on 22.23.5. | same; ran | confirmed |
| 3 | `node:http` has no routing and no body-size limit; the request is a readable stream. `server.close()` stops new connections and closes idle ones; `closeAllConnections()` closes active ones and is called after `close()`. | same | confirmed |
| 4 | Hono 4.13.23 (published 2026-11-26), engines `node >=16.9.0`, no runtime dependencies, MIT. Its Node server, `@hono/node-server` 2.1.11 (published 2026-11-20), engines `>=20`, no runtime dependencies. | [registry: hono](https://registry.npmjs.org/hono/latest), [@hono/node-server](https://registry.npmjs.org/@hono/node-server/latest) | confirmed |
| 5 | Fastify 5.12.8 (published 2026-11-02), MIT, no `engines` field, 15 direct runtime dependencies and 48 packages in a lockfile. Its LTS table lists Fastify 5 on Node 20 and 22 only. | [registry: fastify](https://registry.npmjs.org/fastify/latest), [LTS.md at v5.12.8](https://raw.githubusercontent.com/fastify/fastify/v5.12.8/docs/Reference/LTS.md) | confirmed |
| 6 | Hono routes with `app.get('/path/:id', handler)`, limits a body with `bodyLimit({ maxSize })`, and tests with `app.request(path, init)`, which returns a `Response` without a network port. On Node 22.23.5, `app.request` gave 200, `bodyLimit` 413, and `serve()` over a port 200. Its documents are unversioned. | [Hono docs (website, main)](https://github.com/honojs/website/tree/main/docs); ran | confirmed for Node 22 |
| 7 | `crypto.randomBytes(size)` "generates cryptographically strong pseudorandom data"; `crypto.createHash('sha256')` returns a hash; `crypto.timingSafeEqual(a, b)` compares in constant time, and `a` and `b` "must have the same byte length. An error is thrown if a and b have different byte lengths." Two SHA-256 digests are both 32 bytes. One-shot `crypto.hash` is not stable on Node 22. | [Node.js crypto](https://nodejs.org/api/crypto.html) | confirmed |
| 8 | RFC 6750 §2.1: `credentials = "Bearer" 1*SP b64token`. §3: a request with missing or unusable credentials gets `WWW-Authenticate: Bearer`, with `error="invalid_token"` and 401 for a bad token; a request with no credentials at all should not get an error code. | [RFC 6750](https://www.rfc-editor.org/rfc/rfc6750) | confirmed |
| 9 | `@modelcontextprotocol/server` 2.4.0, the version this workspace pins, exports `WebStandardStreamableHTTPServerTransport` on Web `Request` and `Response`, with a Hono example in its comment, and `requireBearerAuth`. `@modelcontextprotocol/node` 2.1.2 depends on `hono` and `@hono/node-server`. | `node_modules` of `apps/mcp-server`; [registry](https://registry.npmjs.org/@modelcontextprotocol/node/latest) | confirmed |

## What it means for Kronomind

- **Hono and its Node server are two packages with no dependencies**, against Fastify's 48, whose LTS table leaves out the Node 26 that CI runs. With `node:http` alone the app would write its own router, body cap, error mapping and port-based test harness.
- **Requests are validated with the Zod already in the workspace**, inside each handler, so no validator package is added.
- **A token is never stored**: issue it with `randomBytes`, store its SHA-256 digest, and compare digests with `timingSafeEqual`, which cannot throw on two digests.
- **Set the server's limits explicitly**, because the defaults differ by version.
- **MCP over HTTP later** fits the same layer: the SDK's Web-standard transport has a Hono example.

## Open questions

- **unverified**: Hono and Fastify on Node 24 and 26; only Node 22 was run.
- **unverified**: whether Hono's `bearerAuth` compares in constant time. It is not used.
- **unverified**: why `maxHeadersCount` and `keepAliveTimeout` defaults differ between the documents and the runtime.
