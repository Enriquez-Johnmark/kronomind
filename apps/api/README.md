# @kronomind/api

Kronomind's HTTP API, served by Hono with `@hono/node-server` ([ADR 0030](../../docs/architecture/adr/0030-a-caller-proves-who-they-are-with-a-hashed-bearer-token.md)). Every request names a caller, who proves who they are with a bearer token. Like `apps/mcp-server`, it is an application and the composition root, and exports nothing. Its entry point is `src/main.ts`.

> **Not ready for use, and never for patient data.** The API has caller identity (FL-107) but not yet the access filter (FL-108) or the read log (FL-109) of [EPIC-15](../../docs/roadmap/epics/EPIC-15.md). Until both exist, every caller of a namespace reads every fact in it, and no read is recorded. Even then, Kronomind is not ready for real patient data: agreements with every subprocessor, a private deployment, encryption and a professional assessment remain ([ADR 0029](../../docs/architecture/adr/0029-the-safeguards-come-before-postgres.md)). Use invented data only.

## Start it

Node.js `^22.18.0 || >=24`, a clone of the repository, and `pnpm install` at its root. From the root:

```sh
KRONOMIND_DOMAIN=healthcare node apps/api/src/main.ts
```

It prints `listening on http://127.0.0.1:8787, domain healthcare. Not for patient data.` and stops on SIGINT or SIGTERM. The first request that embeds a text downloads the embedding model into `~/.kronomind/models`.

| Variable | Meaning | Default |
|---|---|---|
| `KRONOMIND_DB` | Path of the SQLite file, shared with the MCP server | `~/.kronomind/kronomind.db` |
| `KRONOMIND_DOMAIN` | The domain facts are checked against: `software_development` or `healthcare` | `software_development` |
| `KRONOMIND_API_HOST` | The address to listen on | `127.0.0.1`, this machine only |
| `KRONOMIND_API_PORT` | The port, a whole number from 1 to 65535 | `8787` |

The API serves plain HTTP. TLS is the deployment's ([ADR 0030](../../docs/architecture/adr/0030-a-caller-proves-who-they-are-with-a-hashed-bearer-token.md), Consequences).

## Callers

No route creates a caller. A person creates one in a namespace with the MCP server's command, which prints the token once:

```sh
KRONOMIND_NAMESPACE=patients:invented node apps/mcp-server/src/main.ts callers add "Invented clinician A"
```

The [MCP server's README](../mcp-server/README.md) lists the other `callers` commands: another token, revoke, list. Kronomind stores only the token's SHA-256 digest, so a lost token is replaced, never recovered.

## Routes

Each route sits under `/n/<namespace>/`, with the namespace URL-encoded (`patients%3Ainvented`), and needs `Authorization: Bearer <token>` for a caller of that namespace.

| Route | Does | Answers |
|---|---|---|
| `GET recall?question=…` | Recalls facts, as the `recall` tool does. Optional: `as_of`, `known_at` (dates), `limit` (1 to 100, default 10), `include_archived=true` | 200 with `{ facts }` |
| `POST facts` | Records one fact, as the `record_fact` tool does. Body: `{ fact, source: { kind, locator?, version? } }`, at most 1 MiB | 201 with `{ fact }` when recorded, 200 when it restates a current fact |
| `GET facts/<fact-id>/history` | A fact's history, as the `get_fact_history` tool does | 200 with `{ entries }` |
| `GET proposals` | The pending proposals | 200 with `{ proposals }` |

A request with no `Authorization` header gets 401 with `WWW-Authenticate: Bearer realm="kronomind"`. A token that is malformed, unknown, revoked or for another namespace gets 401 with `error="invalid_token"` (RFC 6750 §3). Any other error is `{ error: { code, message } }`: 400 for invalid input, 404 for not found, 409 for a conflict, 500 otherwise.

The server stops waiting for headers after 20 seconds and for a whole request after 30, closes an idle connection after 5, and takes at most 100 headers. Node's defaults differ by version ([`http-and-identity.md`](../../docs/research/technical/http-and-identity.md), 2).
