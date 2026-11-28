# EPIC-15: Callers, access control and read auditing

| | |
|---|---|
| Status | Completed |
| Phases | 4 |
| Packages | `apps/api`, `@kronomind/core`, `@kronomind/storage`, `@kronomind/graph-rag` |
| Requirements | REQ-32, REQ-34 |

Terms in bold are defined in [`GLOSSARY.md`](../../../GLOSSARY.md). Where another document disagrees with [`INTERFACES.md`](../../architecture/INTERFACES.md), `INTERFACES.md` wins.

The first part of phase 4, ahead of the Postgres store of [EPIC-10](EPIC-10.md), as [ADR 0029](../../architecture/adr/0029-the-safeguards-come-before-postgres.md) decides. **Nothing here makes Kronomind ready for patient data**; tests and demos use invented data only ([ADR 0026](../../architecture/adr/0026-healthcare-proof-before-phase-4.md)).

## Outcome

An HTTP API serves the use cases to several callers. Each request names a **caller** who proves who they are; a caller reads only the facts their access allows; and every read is recorded. These are the three technical safeguards the healthcare proof found missing ([`healthcare-rules.md`](../../research/industries/healthcare-rules.md), H2, H3).

## Scope

- Research and three ADRs: caller identity and the HTTP layer, access labels, the read log (FL-102 to FL-105).
- Callers in the store, the HTTP API, access control in the read path, and the read log (FL-106 to FL-109).
- A test with two invented clinicians (FL-110).

## Out of scope

- The Postgres store and the shared contract suite: [EPIC-10](EPIC-10.md).
- `remember` and MCP over HTTP.
- Encryption, private deployment and agreements with subprocessors.

## Boundaries and constraints

- **Writes go through one door** and **only a domain adapter knows its domain** ([`architecture.md`](../../../.claude/rules/architecture.md)).
- **Schema changes are new migrations**, in both stores, with the contract suite extended ([`data.md`](../../../.claude/rules/data.md)).
- **The access filter is in the read path every lane shares**, never only in a route (ADR 0029).
- **No token is stored, only its hash.**

## Dependencies

| Epic | Why |
|---|---|
| [EPIC-14](EPIC-14.md) | The healthcare proof the safeguards are shown on |
| [EPIC-10](EPIC-10.md) | Its open decisions on identity and the HTTP framework move here |

## Deliverables

- ADR 0029 to ADR 0032 and one research document.
- `apps/api`, migrations for callers, labels and the read log, and the contract cases.

## Success criteria

- The criteria of EPIC-12 for per-fact access control and read-access auditing pass, in both stores.
- A request without a valid identity touches no memory.

## Open decisions

None. Whether MCP over HTTP follows the API was left out of this epic by the owner on 2026-11-28, and stays an open decision of [EPIC-10](EPIC-10.md).

## Review

On 2026-11-28, after FL-110, the `code-review` skill reviewed everything since `ee709df` on two axes, standards and spec, each by an agent with a fresh context.

- **Fixed** (`0aa9550`, `004cdcb`, `840df49`): the stdio server's exit now waits for its output (Q-87); the two invented clinicians run on the SQLite store as well as in memory, so the criteria of EPIC-12 run in both stores through the API; the rule that a caller labels only with its own access labels moved from the HTTP route into `recordStructuredFacts`; `recordReadOfCaller` takes one object instead of four arguments; a store failure while checking a token no longer sends the store's message to a requester not yet known; stale comments, a test name that said nothing was recorded, and comments that said "label" for access label.
- **Recorded:** the answer to `POST facts`, and requests the API refuses for their input, write no read record (Q-89, for the owner). ADR 0032 lists a kind `get_fact` that no route needs, and migration 15 leaves it out (FL-109 evidence).
- **Not pursued, with the reason:** the checks that an identifier or digest is taken read across namespaces, as `create-commit.ts` does for sources: identifiers are unique in the whole database. The internal helpers `withSources`, `factsInTime` and `rankedResults` of the stores take three or four arguments; they are local functions of one file. The CHECK on `read_record.outcome` is a length only; the schema in core checks its value, and a released migration is not edited. The judgement-call smells (duplicated `try`/`catch` and usage recording, strings for caller identifiers, a one-variant command type) were left as they are. The new packages `embedder` and `transport-json`, the secret pattern for caller tokens and `changeFact` keeping an access label were not named by a work item; each is in the evidence of the item that needed it.

## Work items

| ID | Title | Phase | Depends on | Status |
|---|---|---|---|---|
| FL-101 | ADR: the safeguards come before Postgres | 4 | None | Completed |
| FL-102 | HTTP layer and caller identity read in primary sources | 4 | None | Completed |
| FL-103 | ADR: how a caller is identified, and the HTTP layer | 4 | FL-102, FL-101 | Completed |
| FL-104 | ADR: access labels on sources, inherited by facts | 4 | FL-101 | Completed |
| FL-105 | ADR: a log of reads, separate from the audit log | 4 | FL-101 | Completed |
| FL-106 | Callers in the store | 4 | FL-103 | Completed |
| FL-107 | The HTTP API with caller identity | 4 | FL-106, FL-102 | Completed |
| FL-108 | Per-fact access control in the read path | 4 | FL-104, FL-107 | Completed |
| FL-109 | Read-access auditing | 4 | FL-105, FL-107 | Completed |
| FL-110 | Two invented clinicians through the API | 4 | FL-108, FL-109 | Completed |

### FL-101: ADR: the safeguards come before Postgres

| | |
|---|---|
| Status | Completed |
| Phase | 4 |
| Depends on | None |
| Requirements | REQ-32, REQ-34 |
| Components | `docs/architecture/` |

**Objective.** Record why phase 4 starts with caller identity, access control and read auditing on SQLite, and Postgres follows.

**Background.** EPIC-10 puts Postgres first and leaves identity open. The healthcare proof showed that the HIPAA technical safeguards are what Kronomind lacks ([`healthcare-rules.md`](../../research/industries/healthcare-rules.md), H2, H3).

**Outcome.** An accepted ADR 0029, and EPIC-10 and the index agreeing with it.

**Scope.**
- ADR 0029, listed in `DECISIONS.md`.
- EPIC-10 says what moved to this epic.

**Non-goals.**
- Any code.

**Functional requirements.**
1. The ADR names the alternatives rejected.

**Technical requirements.**
- The format of the other ADRs.

**Constraints.**
- [Engineering principles](../../../.claude/rules/engineering-principles.md).

**Acceptance criteria.**
- [x] ADR 0029 is accepted by the owner.
- [x] `pnpm check` passes.

**Validation.** `pnpm check`.

**Completion evidence.** The commits and the owner's acceptance.

**Recorded evidence.** Done on 2026-11-28. ADR 0029 was proposed and accepted by the owner in the session (`6d5ef3e`), and EPIC-10 says which of its open decisions moved here. `pnpm check`: 148 test files and 1,510 tests passed.

### FL-102: HTTP layer and caller identity read in primary sources

| | |
|---|---|
| Status | Completed |
| Phase | 4 |
| Depends on | None |
| Requirements | REQ-32 |
| Components | `docs/research/` |

**Objective.** Record what Node.js, the candidate frameworks and RFC 6750 say about the HTTP layer and bearer tokens, so that the ADRs rest on confirmed findings.

**Background.** EPIC-10 lists the HTTP framework, or none, as not researched.

**Outcome.** A research document with each finding labelled and cited.

**Scope.**
- `docs/research/technical/http-and-identity.md`.

**Non-goals.**
- Choosing; the ADR of FL-103 chooses.

**Functional requirements.**
1. Each finding has a URL, an access date and a label.

**Technical requirements.**
- The format of the other research documents.

**Constraints.**
- [Engineering principles](../../../.claude/rules/engineering-principles.md), "Accuracy".

**Acceptance criteria.**
- [x] The document exists and every finding is labelled.
- [x] `pnpm check` passes.

**Validation.** `pnpm check`.

**Completion evidence.** The commit.

**Recorded evidence.** Done on 2026-11-28 (`9c10727`). [`http-and-identity.md`](../../research/technical/http-and-identity.md) holds nine findings, each with its source and label, read by an agent; the registry facts for Hono, `@hono/node-server` and Fastify and the `timingSafeEqual` rule were checked again from the session. Not run on Node 24 or 26. `pnpm check` passed.

### FL-103: ADR: how a caller is identified, and the HTTP layer

| | |
|---|---|
| Status | Completed |
| Phase | 4 |
| Depends on | FL-102, FL-101 |
| Requirements | REQ-32, REQ-34 |
| Components | `docs/architecture/` |

**Objective.** Decide how a request proves who is calling, how that identity reaches the use cases, and what serves HTTP.

**Background.** The MCP server takes its namespace at start-up and has no caller identity ([`MCP-TOOLS.md`](../../architecture/MCP-TOOLS.md)). HIPAA requires unique user identification and person or entity authentication (H2). FL-102 reads the options.

**Outcome.** An accepted ADR.

**Scope.**
- ADR 0030: the caller, its token, where tokens are kept and how they are compared, the namespaces a caller may use, and the HTTP layer.

**Non-goals.**
- Single sign-on, OAuth and external identity providers.

**Functional requirements.**
1. The ADR says what a caller is, how one is created and revoked, and what a request without a valid identity receives.

**Technical requirements.**
- The format of the other ADRs.

**Constraints.**
- [`architecture.md`](../../../.claude/rules/architecture.md).

**Acceptance criteria.**
- [x] ADR 0030 is accepted by the owner.
- [x] `pnpm check` passes.

**Validation.** `pnpm check`.

**Completion evidence.** The commit and the owner's acceptance.

**Recorded evidence.** Prepared on 2026-11-28. ADR 0030 is written with status proposed and listed in `DECISIONS.md`. The owner accepted it in the session on 2026-11-28 (`0124673`). `pnpm check` passed.

### FL-104: ADR: access labels on sources, inherited by facts

| | |
|---|---|
| Status | Completed |
| Phase | 4 |
| Depends on | FL-101 |
| Requirements | REQ-34 |
| Components | `docs/architecture/` |

**Objective.** Decide what an access label is, how a fact gets it from its sources, and where the filter sits.

**Background.** The research found per-fact access control additive: "a nullable label column plus a filter inside the single read path" ([`other-industries.md`](../../research/industries/other-industries.md)). EPIC-12 asks that a caller without access to a source gets no fact taken only from it, from any lane, from history or from a count.

**Outcome.** An accepted ADR.

**Scope.**
- ADR 0031: the label, its inheritance by a fact with several sources, the caller's labels, and the read path that applies it.

**Non-goals.**
- Checking labels again when a source's permissions change later (EPIC-12, open).

**Functional requirements.**
1. The ADR says what a fact with sources of different labels shows to whom.

**Technical requirements.**
- The format of the other ADRs.

**Constraints.**
- [`data.md`](../../../.claude/rules/data.md).

**Acceptance criteria.**
- [x] ADR 0031 is accepted by the owner.
- [x] `pnpm check` passes.

**Validation.** `pnpm check`.

**Completion evidence.** The commit and the owner's acceptance.

**Recorded evidence.** Prepared on 2026-11-28. ADR 0031 is written with status proposed and listed in `DECISIONS.md`. The owner accepted it in the session on 2026-11-28 (`0124673`). `pnpm check` passed.

### FL-105: ADR: a log of reads, separate from the audit log

| | |
|---|---|
| Status | Completed |
| Phase | 4 |
| Depends on | FL-101 |
| Requirements | REQ-34 |
| Components | `docs/architecture/` |

**Objective.** Decide what a read record holds, where it is written, and how long it is kept.

**Background.** HIPAA audit controls "record and examine activity" (H2). The research says read-access auditing should be "a new, separate log table; high volume". FHIR R4 records reads and queries in AuditEvent (F9).

**Outcome.** An accepted ADR.

**Scope.**
- ADR 0032: the read record, its writer, and its retention.

**Non-goals.**
- Examining the log: a report a person runs comes later.

**Functional requirements.**
1. The ADR says what one recall writes, and that a read that fails is recorded too.

**Technical requirements.**
- The format of the other ADRs.

**Constraints.**
- [`data.md`](../../../.claude/rules/data.md).

**Acceptance criteria.**
- [x] ADR 0032 is accepted by the owner.
- [x] `pnpm check` passes.

**Validation.** `pnpm check`.

**Completion evidence.** The commit and the owner's acceptance.

**Recorded evidence.** Prepared on 2026-11-28. ADR 0032 is written with status proposed and listed in `DECISIONS.md`. The owner accepted it in the session on 2026-11-28 (`0124673`). `pnpm check` passed.

### FL-106: Callers in the store

| | |
|---|---|
| Status | Completed |
| Phase | 4 |
| Depends on | FL-103 |
| Requirements | REQ-32, REQ-34 |
| Components | `@kronomind/core`, `@kronomind/storage` |

**Objective.** Store callers and their token hashes as ADR 0030 decides, in both stores.

**Background.** ADR 0030.

**Outcome.** A caller can be created, found by token and revoked, through the store interface.

**Scope.**
- A migration, the store methods, the contract cases, and a command a person runs to create and revoke a caller.

**Non-goals.**
- The API: FL-107.

**Functional requirements.**
1. A token is never stored, only its hash.
2. A revoked caller is never found by its token.

**Technical requirements.**
- A new numbered migration.

**Constraints.**
- [`data.md`](../../../.claude/rules/data.md).

**Acceptance criteria.**
- [x] A contract test creates a caller, finds it by its token, revokes it, and no longer finds it, in both stores.
- [x] A test shows no token text is stored.
- [x] `pnpm check` passes.

**Validation.** The storage contract suite and `pnpm check`.

**Completion evidence.** The commits and the `pnpm check` output.

**Recorded evidence.** Done on 2026-11-28 in a cloud session on Linux x64 with Node.js 22, test-first with the `tdd` skill, after the owner settled the design in a `grilling` round: methods on `MemoryStore`; one namespace per caller (ADR 0011); access labels fixed at creation; callers and tokens in two tables; a `kmt_` prefix the secret check knows; the digest in `core`; the command's five forms; and the four test seams below.

- **The store** (`4f9fdfb`): `Caller` and `CallerToken` with their schemas, `digestToken`, and six methods, `createCaller`, `addCallerToken`, `revokeCaller`, `revokeCallerToken`, `findCallerByTokenDigest` and `listCallers`, written outside `commit` like fact usage, in the in-memory store and in SQLite through migration `0013_add_caller.sql`. `already_invalidated` now also means a caller or token already revoked. The schema inventory classifies the twelve new columns as not content.
- **The secret check** (`52878ae`): the kind `kronomind_caller_token`, `kmt_` and 43 base64url characters.
- **The command** (`a2fa9c2`): `callers add|token|revoke|revoke-token|list`. A token is `kmt_` and `randomBytes(32)` in base64url, printed once; only its digest is stored.
- **The seams, as agreed:** (1) contract cases I1 to I7 in both stores, raising the registered count to 107; (2) `digestToken` against a SHA-256 worked out with Python's `hashlib`; (3) five command tests on an in-memory store, one of which shows an issued token refused by the secret check; (4) `caller-migration.test.ts`. Each slice was seen red before it was made green. By hand: with the token's revocation left out of the SQLite lookup, I2 failed; with any one column clause left out of a revocation trigger, the migration test failed, after a first version of that test was found not to catch it and was strengthened; with the digest format check left out, the format test failed. All were restored.
- **Differs from the item as written:** `digestToken` uses the Web Crypto global through `hashContent`, not `node:crypto`: `core` imports no Node module, which the owner was told after the grilling round. A caller's name is not erasable by purge, as an entity name is not (Q-84); `SCHEMA.md` says so.
- **The documentation:** `INTERFACES.md`, `SCHEMA.md`, `SYSTEM-BOUNDARIES.md`, the app's guide, and the glossary terms caller, access label, visible fact and read record.
- **`pnpm check`:** 151 test files and 1,535 tests passed.

### FL-107: The HTTP API with caller identity

| | |
|---|---|
| Status | Completed |
| Phase | 4 |
| Depends on | FL-106, FL-102 |
| Requirements | REQ-32, REQ-34 |
| Components | `apps/api` |

**Objective.** Serve the use cases over HTTP, to callers who prove who they are.

**Background.** EPIC-10, "An HTTP API application"; ADR 0030.

**Outcome.** `apps/api`, a second composition root, with routes for recall, recording a structured fact, a fact's history and the proposals.

**Scope.**
- The app, its routes, its configuration, and its tests without a network port where the HTTP layer allows.

**Non-goals.**
- `remember` over HTTP, which sends text to an LLM.
- MCP over HTTP.

**Functional requirements.**
1. A request without a valid token gets 401 and touches no memory.
2. A caller uses only the namespaces it is allowed.
3. Each route translates its input, calls one use case, and translates the `Result`.

**Technical requirements.**
- The HTTP layer of ADR 0030.

**Constraints.**
- [`architecture.md`](../../../.claude/rules/architecture.md).

**Acceptance criteria.**
- [x] A test calls each route with and without a valid token.
- [x] A test shows a caller refused a namespace it is not allowed.
- [x] `pnpm check` passes.

**Validation.** API tests and `pnpm check`.

**Completion evidence.** The commits and the `pnpm check` output.

**Recorded evidence.** Done on 2026-11-28 in a cloud session on Linux x64 with Node.js 22, test-first with the `tdd` skill, after the owner settled six questions in a `grilling` round: the embedder and the tools' JSON shapes move to packages; the routes are recall, recording a structured fact, a fact's history and the proposals; the namespace sits in the path; the API listens on `127.0.0.1` by default; callers are still made with the command; and the test seams below.

- **The packages** (`6722d68`, `0ed9e28`): `packages/embedder` holds `createLocalEmbedder`, moved from `apps/mcp-server`, and `packages/transport-json` the JSON of a fact's input and output, a recall and a fact's history, which the MCP tools now share with the API. Lint rules forbid importing either from `graph-rag`, `maintenance` and `storage`.
- **The app** (`869c547`): `apps/api`, with Hono 4.13.23 and `@hono/node-server` 2.1.11 pinned in the catalog. `create-api.ts` checks the bearer token on every route under `/n/<namespace>/`, then each route translates its input, calls one use case and translates the `Result`; `start-api-server.ts` sets the header and request timeouts, the keep-alive timeout and the header count; `main.ts` is the composition root. The clean install packs only the MCP server among the apps (`c890f29`), since `apps/api` is not for use yet.
- **The seams, as agreed:** (1) the routes through `app.request`, without a port, on `createTestDeps`; (2) the configuration as a pure function; (3) one test on a real port that the server starts with its limits and closes. Each slice was seen red before it was made green. A test calling all four routes with no token and with an unknown one was added after the first pass (`82cb798`). By hand: with the token check left off the recall and proposals routes, three tests failed; with a missing header answered as an invalid token, the challenge test failed. Both were restored.
- **Run end to end** on a temporary database: a caller made with `callers add`, the API started with `KRONOMIND_DOMAIN=healthcare`; no token gave 401 with the challenge, the token gave 200 and `{"proposals":[]}`, the same token on another namespace gave 401, and SIGTERM closed the server and the store.
- **Differs from the item and ADR 0030 as written:** a token for another namespace gets 401 `invalid_token`, not 403, because a caller belongs to one namespace (ADR 0011) and is looked up by digest within the namespace of the path, so a token of another namespace matches no caller there. There is no `timingSafeEqual` step: the store finds the caller by indexed equality on the digest and never returns the digest, so there are no two digests to compare; the token is 256 random bits, and the compared value is its SHA-256. Refused requests are not yet recorded: the read log is FL-109. The recall route records fact usage as the `recall` tool does, and a fact recorded over HTTP has the trigger `agent`.
- **The documentation:** the app's guide, with the warning that it is not for use until FL-108 and FL-109 and never for patient data; `SYSTEM-BOUNDARIES.md` (`b4130ad`); the note in EPIC-10 that the embedder moved.
- **CI:** run 255, on `b4130ad`, which holds every code change above, passed all six jobs: the check on Node 22 and 26 on Linux and macOS arm64, and the clean install on both. Run 256, on `82cb798`, which adds only the test file, passed the four checks and the clean install on macOS; its clean install on Linux failed in the script's step that installs the archives with npm from the public registry, when npm timed out connecting to the network (`ETIMEDOUT`, `ENETUNREACH`). The next run, on `c18dfc0`, passed all six jobs, the clean install on Linux included.
- **Not run:** Node.js 24 and 26 locally.
- **`pnpm check`:** 154 test files and 1,545 tests passed.

### FL-108: Per-fact access control in the read path

| | |
|---|---|
| Status | Completed |
| Phase | 4 |
| Depends on | FL-104, FL-107 |
| Requirements | REQ-34 |
| Components | `@kronomind/core`, `@kronomind/storage`, `@kronomind/graph-rag`, `apps/api` |

**Objective.** Let a caller read only the facts its access allows, as ADR 0031 decides.

**Background.** ADR 0031; the success criterion of EPIC-12 for per-fact access control.

**Outcome.** Every read returns only what the caller may see.

**Scope.**
- A migration for the label, the filter in both stores' read path, the caller's labels in the read query, and the API passing them.

**Non-goals.**
- Reading a label from a FHIR record's `meta.security`: FL-110, its first use. Tests set labels directly.
- Re-checking labels when a source changes.

**Functional requirements.**
1. A caller without access to a source gets no fact taken only from that source, from any retrieval lane, from fact history, or from a count.

**Technical requirements.**
- A new numbered migration; the contract suite gains the cases.

**Constraints.**
- [`data.md`](../../../.claude/rules/data.md).

**Acceptance criteria.**
- [x] Contract tests show the rule for each lane, for history and for a count, in both stores.
- [x] An API test shows two callers seeing different facts of one namespace.
- [x] `pnpm check` passes.

**Validation.** The storage contract suite, API tests and `pnpm check`.

**Completion evidence.** The commits and the `pnpm check` output.

**Recorded evidence.** Done on 2026-11-28 in a cloud session on Linux x64 with Node.js 22, test-first with the `tdd` skill, after the owner settled six questions in a `grilling` round: a required `access` field on the five reads that return facts, `null` for a read with no caller; the labels in `OperationDeps`; only the visible sources of a visible fact, and only explanations from them; hidden facts left out of history with link identifiers kept; a caller's own label on what it records, and writes unfiltered; and the test seams below. The owner then accepted the author's recommendations in advance; the one decision taken that way is that a proposal is listed for a caller only when its own source can be read too. All are in [ADR 0034](../../architecture/adr/0034-what-a-caller-sees-of-a-fact-it-may-read.md).

- **The label** (`e194095`): `AccessLabel`, `Source.accessLabel` and `NewSource.accessLabel`, and migration `0014_add_source_access_label.sql`, whose trigger now names the column, so a purge keeps it. The schema inventory classifies it as not content.
- **The filter in both stores** (`44fcb02`): `ReadAccess`, `canReadSource` and `canReadFact` in core; `access` on `getFact`, `listFacts`, `searchFactsByVector`, `searchFactsByKeyword` and `listPendingProposals`; in SQLite one `ACCESS_PREDICATE` beside the time predicate, in the same query, so a lane's limit counts only visible facts. Every existing call passes `null`.
- **Only readable sources** (`39131d9`): both stores drop from a visible fact the sources the reader may not read.
- **The use cases** (`6b73613`): `OperationDeps.access`; `recall`, `getFactHistory`, including its explanations, and the read-back of `recordStructuredFacts` pass it. The MCP server over stdio, the recall hook, maintenance, the commands and the evals pass `null`. `readLiveFact` and `findConflictCandidates` read every fact, with the reason beside them.
- **The API** (`b23990b`): each request reads with its caller's labels; `POST facts` takes an optional `source.access_label`, which must be one of the caller's labels, else 400.
- **The seams, as agreed:** (1) contract cases B1 to B7 in both stores, raising the registered count from 107 to 114: the label read back; a fact from a labelled source left out of the vector lane, the keyword lane, `listFacts` with `time: 'all'` (the read of history and of the graph lane) and `getFact`; visible through any one allowed source; everything with no caller; the filter before the limit; proposals; and only readable sources; (2) `source-access-label-migration.test.ts`; (3) a recall test across all three lanes and two history tests, on the in-memory store; (4) three API tests with two invented callers, `ward:a` and `ward:b`: recall and history, a label not the caller's own, and the proposals; (5) the benchmark below. A query plan test shows the source links searched by their primary key, with no scan. Each slice was seen red before it was made green. By hand: the SQLite predicate made always true, and `canReadFact` made always true, each failed B2, B5 and B6; the source filter left out failed B7; the label left out of the trigger failed the migration test; history explaining from any source, and recall ignoring the caller, each failed its test; the API passing no access, and accepting any label, each failed its test. All were restored.
- **A count:** no use case or store method returns a count of facts, so none can leak one; the criterion holds with nothing to filter.
- **The benchmark of REQ-35**, `pnpm bench` on this machine (Linux x64, 4 cores, Node.js 22.23.5, SQLite 3.54.1), before at `9310a0c` and after at `b23990b`, every budget met both times. Recall p95 for no caller: 39.3 and 41.5 ms at 10,000 facts, 253.7 and 239.8 ms at 100,000. A new reported row (`4f8b758`), recall for a caller with a label, all sources open: 44.1 ms at 10,000 and 322.8 ms at 100,000, against the 500 ms budget of recall.
- **Differs from the item as written:** the FHIR import's labels from `meta.security` moved to FL-110, as the owner decided. The parity test of `interfaces-parity.test.ts` did not fail when the store's queries gained `access`: its check of equal types misses a difference in a method's parameter, and only the reference types were updated. That is left for the review at the end of the epic.
- **Consequences, as ADR 0034 says:** a caller can see the identifier of a hidden fact in a link, or in the store's conflict message if two writers race; never its text.
- **The documentation:** ADR 0034, `INTERFACES.md`, `SCHEMA.md`, `SYSTEM-BOUNDARIES.md`, and the API's guide (`c15229c`).
- **CI:** run 263, on `c15229c`, passed every job.
- **Not run:** Node.js 24 and 26 locally.
- **`pnpm check`:** 156 test files and 1,569 tests passed.

### FL-109: Read-access auditing

| | |
|---|---|
| Status | Completed |
| Phase | 4 |
| Depends on | FL-105, FL-107 |
| Requirements | REQ-34 |
| Components | `@kronomind/core`, `@kronomind/storage`, `apps/api` |

**Objective.** Record every read, as ADR 0032 decides.

**Background.** ADR 0032; the success criterion of EPIC-12: "one record per recall, naming the caller and the facts returned".

**Outcome.** A person can list who read which facts and when.

**Scope.**
- A migration for the read log, its write on every read, and a command a person runs to list it.

**Non-goals.**
- Alerts and analysis of the log.

**Functional requirements.**
1. Each recall writes one record naming the caller and the facts returned.
2. A read refused for access is recorded too. A refused request whose token matches no caller in the namespace, including a token of another namespace, is recorded with no caller, the namespace of its path, the outcome `unauthorized` and no facts ([ADR 0033](../../architecture/adr/0033-a-token-is-looked-up-within-its-namespace.md)). Whether many such requests can fill the log is Q-88.

**Technical requirements.**
- A new numbered migration.

**Constraints.**
- [`data.md`](../../../.claude/rules/data.md).

**Acceptance criteria.**
- [x] A test shows one record per recall, naming the caller and the facts returned.
- [x] A test shows a refused read recorded.
- [x] `pnpm check` passes.

**Validation.** Contract and API tests, `pnpm check`.

**Completion evidence.** The commits and the `pnpm check` output.

**Recorded evidence.** Done on 2026-11-28 in a cloud session on Linux x64 with Node.js 22, test-first with the `tdd` skill. The owner accepted the author's recommendations in advance, before going away, so no `grilling` round was held: the five decisions are in [ADR 0035](../../architecture/adr/0035-a-read-is-answered-only-once-it-is-recorded.md) for the owner to review. They are that the caller travels in the dependencies, that a read is answered only once it is recorded, that a failed read is recorded with its error code, that a refused request is recorded by the API without waiting on the log, and that a record's facts are a JSON array.

- **The caller in the dependencies** (`da24cc0`): `OperationDeps.caller` replaces the `access` of FL-108, with `readAccessOf` in core; behaviour unchanged.
- **The store** (`4eb48d3`, `45fec01`): `ReadRecord`, `recordRead` and `listReadRecords` in both stores, outside `commit`, and migration `0015_add_read_record.sql`, whose checks tie a refused request to no caller and no facts, and whose triggers refuse every update and delete. `45fec01` counts the new shape in the parity test, which `4eb48d3` was committed without: a check failed and the commit went ahead, because the command chained the commit with `;`. It was not pushed, and was fixed in a new commit, not by rewriting it.
- **The use cases** (`8909cbd`): `recall` and `getFactHistory` record each read by a caller through one helper, `recordReadOfCaller`, and fail with the store's error when the record cannot be written. The recall hook gains an identifier generator.
- **The API** (`52ed22f`): every refused request is recorded with no caller; the proposals route goes through a new use case, `listPendingProposals`, which records the read.
- **The command** (`5fd8b67`): `reads list`, by caller, fact or half-open period, with a limit.
- **The seams:** (1) contract cases J1 to J5 in both stores, raising the registered count from 114 to 119; (2) `read-record-migration.test.ts`; (3) four recall tests, two history tests and two proposals tests on the in-memory store: one record per read with the caller, the time and the facts, none with no caller, a failed read with its code, and a read that cannot be recorded answered with the failure; (4) an API test with two invented callers that reads the log after a recall, a hidden fact's history, the proposals, a bad token and no token; (5) the parser and the command. Each slice was seen red before it was made green, but the migration test, written after the migration and then broken by hand. By hand: the refused-request check and the update trigger left out of the migration each failed it; the helper answering although the record failed, and recording nothing, each failed the use-case tests; the API refusing without recording failed its test. All were restored.
- **Run end to end** on a temporary database: an invented caller made with `callers add`, the API started, one recall with its token and one request with a bad token, then `reads list` printed the recall with the caller's identifier and the refusal with `-`.
- **The benchmark of REQ-35**, `pnpm bench` at `5fd8b67` with the fix of `d98f28b`, every budget met: recall for a caller with a label, now with its record, 45.7 ms p95 at 10,000 facts and 320.6 ms at 100,000, against 44.1 and 322.8 without the record in FL-108. Recall for no caller: 39.3 and 246.3 ms. The first run failed: the benchmark made a new identifier counter for every question, so the second record reused an identifier. `pnpm check` does not run the benchmark, so only the run found it.
- **Q-88:** 2,000 refused requests through the app in one process took 0.42 s, about 4,700 records a second, the same on two runs. The limit is not decided; the API's guide now says to put a limit in front of it.
- **Differs from the item and ADR 0032 as written:** there is no `get_fact` kind, since no route reads one fact on its own; a request with no token at all is recorded as refused, as a bad token is; and a path whose namespace is not valid is refused without a record, since it names no namespace.
- **The documentation:** ADR 0035, `INTERFACES.md`, `SCHEMA.md`, `SYSTEM-BOUNDARIES.md`, the glossary's read record, both apps' guides, and Q-88 (`d68251b`).
- **CI:** run 266, on `d68251b`, passed every job.
- **Not run:** Node.js 24 and 26 locally.
- **`pnpm check`:** 159 test files and 1,595 tests passed.

### FL-110: Two invented clinicians through the API

| | |
|---|---|
| Status | Completed |
| Phase | 4 |
| Depends on | FL-108, FL-109 |
| Requirements | REQ-34 |
| Components | `apps/api`, `apps/mcp-server/evals` |

**Objective.** Show, on invented data, the three safeguards working together.

**Background.** The healthcare proof of EPIC-13 and EPIC-14, now with callers.

**Outcome.** A test, and a section of the demo, in which two invented clinicians with different access read one invented patient's memory.

**Scope.**
- An API test on invented FHIR records with two callers and two labels.
- The FHIR import reading a source's access label from the record's `meta.security`, where the person importing asks it to ([ADR 0031](../../architecture/adr/0031-access-labels-sit-on-sources-and-facts-inherit-them.md)).

**Non-goals.**
- Real data of any kind.

**Functional requirements.**
1. Each clinician sees only what their labels allow, and the read log names both.

**Technical requirements.**
- Invented data only, as ADR 0026 requires.

**Constraints.**
- [ADR 0026](../../architecture/adr/0026-healthcare-proof-before-phase-4.md).

**Acceptance criteria.**
- [x] The test passes and shows both clinicians' reads in the log.
- [x] `pnpm check` passes.

**Validation.** The API test and `pnpm check`.

**Completion evidence.** The commits and the `pnpm check` output.

**Recorded evidence.** Done on 2026-11-28 in a cloud session on Linux x64 with Node.js 22, test-first with the `tdd` skill. The owner accepted the author's recommendations in advance, so no `grilling` round was held. The decisions taken that way: the person importing names one code system with `--label-system <uri>`, and a resource's code of it in `meta.security` becomes its source's access label; a resource with no code of it stays open, as ADR 0031 says; a resource with two is reported `not_mapped`, because a source carries one label; without the flag every source is open. FHIR R4 gives `Meta.security` as `0..*` `Coding`, "Security labels applied to this resource", and leaves their use for access control to local agreement ([resource.html#Meta](https://hl7.org/fhir/R4/resource.html#Meta), [security-labels.html](https://hl7.org/fhir/R4/security-labels.html), read on 2026-11-28 by an agent of the session; **confirmed**).

- **The import** (`5d384f3`): `labelSystem` on the import's input and the command's flag. Writing it found a gap: `changeFact` built its own source and dropped the label, so a labelled record that reported a change would have left an open source holding the record's whole content. It now keeps the label. Its test was first written so that it could not fail, because the stored fact was hidden as well; it was rewritten with an open stored fact, and then failed with the label dropped by hand.
- **The API test** (`c3e266f`, `9c74205`): `two-clinicians.test.ts` imports three invented records of one invented patient, a medication labelled `ward:cardiology`, a condition labelled `ward:psychiatry` and an allergy with no label, and makes two invented clinicians, one per label. Over the API each recalls the medication or the condition of its ward and the allergy, the cardiology clinician gets 404 for the condition's history, and the read log holds both recalls and the refused history, each with its caller. It passed on its first run, since it joins finished slices; with the import made to ignore the labels by hand, it failed. `c3e266f` was committed with a format error: the check failed, and the commit went ahead because its exit code was read through a pipe. It was not pushed, and `9c74205` formats the file; from then on each commit waits on the check's own exit code.
- **The demo** (`5b6093c`): section 6 of `demo healthcare` shows the same on a second invented patient, through the use cases with a caller, and prints the read log.
- **The documentation** (`859e981`): the MCP server's guide, for the flag and the demo.
- **CI:** run 268, on `859e981`, passed every job.
- **Not run:** Node.js 24 and 26 locally; the demo over HTTP.
- **`pnpm check`:** 160 test files and 1,602 tests passed.
