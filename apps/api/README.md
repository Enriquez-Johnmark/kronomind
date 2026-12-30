# @kronomind/api

Kronomind's HTTP API, served by Hono with `@hono/node-server` ([ADR 0030](../../docs/architecture/adr/0030-a-caller-proves-who-they-are-with-a-hashed-bearer-token.md)). Every request names a caller, who proves who they are with a bearer token. Like `apps/mcp-server`, it is an application and the composition root, and exports nothing. Its entry point is `src/main.ts`.

> **Never for patient data.** The API has the three safeguards of [EPIC-15](../../docs/roadmap/epics/EPIC-15.md): caller identity (FL-107), the access filter (FL-108) and the read log (FL-109). Even so, Kronomind is not ready for real patient data: agreements with every subprocessor, a private deployment, encryption and a professional assessment remain ([ADR 0029](../../docs/architecture/adr/0029-the-safeguards-come-before-postgres.md)). Use invented data only.

## Start it

Node.js `^22.18.0 || >=24`, a clone of the repository, and `pnpm install` at its root. From the root:

```sh
KRONOMIND_DOMAIN=healthcare node apps/api/src/main.ts
```

It prints `listening on http://127.0.0.1:8787, domain healthcare, on SQLite. Not for patient data.` and stops on SIGINT or SIGTERM. The first request that embeds a text downloads the embedding model into `~/.kronomind/models`.

| Variable | Meaning | Default |
|---|---|---|
| `KRONOMIND_DB` | Path of the SQLite file, shared with the MCP server | `~/.kronomind/kronomind.db` |
| `KRONOMIND_POSTGRES_URL` | The address of a Postgres database to use in place of SQLite. Never set with `KRONOMIND_DB`. The user and the password may come from `PGUSER` and `PGPASSWORD` | None: SQLite |
| `KRONOMIND_POSTGRES_SCHEMA` | The schema of that database the memory lives in, created if it does not exist | `public` |
| `KRONOMIND_DOMAIN` | The domain facts are checked against: `software_development`, `healthcare`, `customer_support` or `personal_business`, the last three for invented data only | `software_development` |
| `KRONOMIND_API_HOST` | The address to listen on | `127.0.0.1`, this machine only |
| `KRONOMIND_API_PORT` | The port, a whole number from 1 to 65535 | `8787` |
| `ANTHROPIC_API_KEY` | The key of the LLM that `POST documents` extracts facts with and judges conflicts with. It goes to the Anthropic client and nowhere else | None: `POST documents` answers 500 `llm_failed`, every other route works |

### On Postgres

With `KRONOMIND_POSTGRES_URL` set, the API keeps its memory in PostgreSQL 18 with pgvector 0.8.7, the only versions tested ([ADR 0039](../../docs/architecture/adr/0039-the-postgres-store-lives-in-packages-storage.md)). A superuser creates the `vector` extension once, before the first start, because it is not trusted:

```sh
psql -c "CREATE EXTENSION IF NOT EXISTS vector"
```

The first start brings the schema up to date. The MCP server still runs on SQLite only, but its commands for the API, `callers`, `reads`, `proposals`, `annotations` and `purge`, open the same Postgres database when the same two variables are set, so that a person can create the API's callers there:

```sh
KRONOMIND_POSTGRES_URL=postgres://db.example/kronomind KRONOMIND_NAMESPACE=patients:invented node apps/mcp-server/src/main.ts callers add "Invented clinician A"
```

The API serves plain HTTP. TLS is the deployment's ([ADR 0030](../../docs/architecture/adr/0030-a-caller-proves-who-they-are-with-a-hashed-bearer-token.md), Consequences).

## Callers

No route creates a caller. A person creates one in a namespace with the MCP server's command, which prints the token once:

```sh
KRONOMIND_NAMESPACE=patients:invented node apps/mcp-server/src/main.ts callers add "Invented clinician A"
```

The [MCP server's README](../mcp-server/README.md) lists the other `callers` commands: another token, revoke, list. Kronomind stores only the token's SHA-256 digest, so a lost token is replaced, never recovered.

## Access labels

A caller holds the access labels it was created with (`callers add <name> --label ward:a`), and a source may carry one ([ADR 0031](../../docs/architecture/adr/0031-access-labels-sit-on-sources-and-facts-inherit-them.md)). A caller reads a fact when at least one of its sources has no label or one of the caller's, and sees only those sources of it ([ADR 0034](../../docs/architecture/adr/0034-what-a-caller-sees-of-a-fact-it-may-read.md)). A fact it may not read is left out of recall, of history and of the proposals, and its history answers 404 as an unknown fact does. Every fact comes with its annotations and their text, whoever reads it, because a statement of disagreement must go wherever the fact goes ([ADR 0036](../../docs/architecture/adr/0036-an-annotation-is-linked-to-a-fact-and-travels-with-it.md)).

## Who changed a fact

Every change a caller makes over the API names that caller in the audit log, stored once per change set ([ADR 0038](../../docs/architecture/adr/0038-a-change-names-the-caller-it-was-made-for.md)). A fact's history shows it as `caller_id`, the caller's identifier, to anyone who may read the fact; `callers list` gives the name. The history also holds the entries of every proposal over the fact, so it names the caller a proposal was made for and the approver who decided it. A change made over MCP, by a command or by maintenance names no caller.

## The read log

Every read by a caller is recorded before it is answered: who, when, the kind of read, how it ended, and the identifiers of the facts it returned, never the question or a fact's text ([ADR 0032](../../docs/architecture/adr/0032-every-read-by-a-caller-is-recorded-in-a-read-log.md), [ADR 0035](../../docs/architecture/adr/0035-a-read-is-answered-only-once-it-is-recorded.md)). A read that cannot be recorded answers 500 with `storage_failed` and returns nothing. A refused request is recorded with no caller. A person lists the log with the MCP server's command:

```sh
KRONOMIND_NAMESPACE=patients:invented node apps/mcp-server/src/main.ts reads list --since 2026-06-01
```

Refused requests are not limited in number, and each adds a record (Q-88). Put the API behind something that limits requests before it is reachable by anyone untrusted.

## Routes

Each route sits under `/n/<namespace>/`, with the namespace URL-encoded (`patients%3Ainvented`), and needs `Authorization: Bearer <token>` for a caller of that namespace.

| Route | Does | Answers |
|---|---|---|
| `GET recall?question=…` | Recalls facts, as the `recall` tool does. Optional: `as_of`, `known_at` (dates), `limit` (1 to 100, default 10), `include_archived=true` | 200 with `{ facts }` |
| `POST facts` | Records one fact, as the `record_fact` tool does. Body: `{ fact, source: { kind, locator?, version?, access_label? } }`, at most 1 MiB. `access_label` must be one of the caller's own labels, else 400; left out, the source is open | 201 with `{ fact }` when recorded, 200 when it restates a current fact |
| `POST documents` | Remembers one version of a patient document, as the `remember` tool does, under the caller ([ADR 0043](../../docs/architecture/adr/0043-a-document-version-is-one-source-remembered-over-the-api.md)). Body: `{ text, locator, version, kind, access_label? }`, the text at most 20,000 characters and the kind `document` or `scanned_document`. The version is one source, holding the text and its hash. A new fact is recorded at once; a changed one becomes a proposal under `human_approval` and is listed in `skipped` with its `proposal_id` | 201 with `{ facts, skipped }` when a fact was recorded, 200 otherwise; 500 `llm_failed` with no key |
| `GET facts/<fact-id>/history` | A fact's history, as the `get_fact_history` tool does. Each change names the caller it was made for in `caller_id`, or `null` for none (ADR 0038) | 200 with `{ entries }` |
| `POST facts/<fact-id>/feedback` | Reports that a recalled fact was right, wrong or out of date, as the `give_feedback` tool does (FL-147). Body: `{ signal, comment? }`, the signal `right`, `wrong` or `outdated` and the comment 1 to 1,000 characters. What follows depends on the correction policy of the fact's predicate | 201 with `{ feedback_id, follow_up }`; 404 for a fact the caller may not read. The feedback is recorded first and acted on after, so another error, such as 500, can mean that it is on record and nothing followed: read the fact's history before sending it again |
| `POST facts/<fact-id>/annotations` | Links an annotation to a fact the caller may read (FL-116, ADR 0036). Body: `{ kind, text }`, the kind one of `amendment_request`, `amendment_denial`, `statement_of_disagreement` and `rebuttal`, in that order on a fact | 201 with `{ annotation_id }`; 404 for a fact the caller may not read |
| `GET proposals` | The pending proposals | 200 with `{ proposals }` |
| `POST proposals/<proposal-id>/approve` | An approver applies a pending proposal that another caller's request made, or that no caller made (ADR 0042) | 200 with `{ changed_fact_id, new_fact_id }`; 403 for a caller that is not an approver or proposed it; 404 for a proposal it may not see; 409 for one decided |
| `POST proposals/<proposal-id>/reject` | An approver rejects it, under the same rules | 200 with `{ proposal_id, decision }` |
| `GET merge-proposals` | The pending merge proposals, each with both entities, to any caller of the namespace (FL-137) | 200 with `{ merge_proposals }` |
| `POST merge-proposals/<proposal-id>/approve` | An approver merges the two entities, when it may read every fact of both (ADR 0042, 8) | 200 with `{ merge_id }`; 403, 404 and 409 as above |
| `POST merge-proposals/<proposal-id>/reject` | An approver rejects the merge, which the duplicate job then never makes | 200 with `{ proposal_id, decision }` |

A request with no `Authorization` header gets 401 with `WWW-Authenticate: Bearer realm="kronomind"`. A token that is malformed, unknown, revoked or for another namespace gets 401 with `error="invalid_token"` (RFC 6750 §3). Any other error is `{ error: { code, message } }`: 400 for invalid input, 403 when the caller may not do it, 404 for not found, 409 for a conflict, 500 otherwise.

The server stops waiting for headers after 20 seconds and for a whole request after 30, closes an idle connection after 5, and takes at most 100 headers. Node's defaults differ by version ([`http-and-identity.md`](../../docs/research/technical/http-and-identity.md), 2).
