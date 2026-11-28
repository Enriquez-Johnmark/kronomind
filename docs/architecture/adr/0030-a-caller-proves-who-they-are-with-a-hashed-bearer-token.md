# A caller proves who they are with a bearer token stored only as a hash; Hono serves HTTP

Status: accepted, by the owner on 2026-11-28. Two points are superseded by [ADR 0033](0033-a-token-is-looked-up-within-its-namespace.md): a token of another namespace gets 401, not 403, and there is no `timingSafeEqual` step.

A **caller** is a person or a program that uses Kronomind's HTTP API. Each has an identifier, a name for people, the namespaces it may use, and one or more tokens. A token is 32 random bytes from `crypto.randomBytes`, given to the caller once, base64url-encoded. Kronomind stores only its SHA-256 digest, made with `crypto.createHash('sha256')`. A request carries the token in `Authorization: Bearer <token>` (RFC 6750 §2.1); the API hashes it, finds the caller by digest, and confirms with `crypto.timingSafeEqual` on the two 32-byte digests. A revoked caller or token is kept on record with when it was revoked, and is never found again.

A person creates and revokes a caller with a command, as they decide proposals and purges: no route creates a caller.

A request with no token, a token that matches no caller, or a revoked one gets 401 with `WWW-Authenticate: Bearer`, and `error="invalid_token"` when a token was given (RFC 6750 §3). A caller asking for a namespace it may not use gets 403. Neither touches memory, and both are recorded in the read log (ADR 0032).

The identity of the caller travels to the use cases as a value in their dependencies, beside the namespace, so that the read path can filter by it (ADR 0031) and the read log can name it.

The API is served by Hono with `@hono/node-server`, both pinned. Request bodies are parsed with the workspace's Zod inside each handler. The server's timeouts and header limits are set explicitly. The MCP server over stdio is unchanged.

## Why

- **HIPAA requires unique user identification and person or entity authentication** ([`healthcare-rules.md`](../../research/industries/healthcare-rules.md), H2). A token per caller identifies one caller per request.
- **A stored digest cannot be used as a token.** A copy of the database gives no one a working token. 32 random bytes make guessing infeasible, so a plain digest needs no slow hash.
- **Hono is two packages with no dependencies**, tested without a port through `app.request`, and the MCP SDK's HTTP transport has a Hono example for later ([`http-and-identity.md`](../../research/technical/http-and-identity.md), 4, 6, 9). Fastify brings 48 packages and does not list the Node 26 that CI runs (5).

## Alternatives rejected

- **`node:http` alone.** The app would write its own router, body limit, error mapping and port-based tests: more code to get right than one dependency to pin.
- **Fastify.** For its 48 packages and its LTS table (above).
- **Tokens stored in plain text, or compared with `===`.** A database copy would hand out working tokens, and a plain comparison can leak by timing.
- **OAuth or an external identity provider now.** It is the usual way for an organisation, and a later ADR can add it in front of the same caller record; nothing yet needs it.
- **Hono's `bearerAuth`.** Whether it compares in constant time was not verified; the check is a few lines on `node:crypto`.

## Consequences

- A new table of callers and their token digests, by migration in both stores (FL-106).
- A token lost is replaced, never recovered.
- Each request costs one indexed lookup by digest.
- Transport security, TLS, is the deployment's: the API serves plain HTTP behind whatever terminates TLS.
