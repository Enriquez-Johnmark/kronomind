# EPIC-10: Generic core and Postgres

| | |
|---|---|
| Status | Completed |
| Phases | 4 |
| Packages | `packages/adapters`, `packages/storage`, `packages/graph-rag`, `apps/api`, `apps/mcp-server` |
| Requirements | REQ-31, REQ-32 |

Terms in bold are defined in [`GLOSSARY.md`](../../../GLOSSARY.md). Where another document disagrees with [`INTERFACES.md`](../../architecture/INTERFACES.md), `INTERFACES.md` wins.

The second part of phase 4, after [EPIC-15](EPIC-15.md) built the HTTP API and its safeguards ([ADR 0029](../../architecture/adr/0029-the-safeguards-come-before-postgres.md)). Planned with the owner in `grilling` round 1 on 2026-11-29; the owner accepted the author's nine recommendations in advance.

## Outcome

Kronomind stops assuming one domain and one database. The software development **domain** leaves `graph-rag` and becomes a **domain adapter**, so that nothing outside an adapter knows a domain. A second storage adapter, on PostgreSQL 18 with pgvector, passes the same storage contract suite as the SQLite adapter, and the HTTP API can run on it.

## Scope

- Research, a spike, and two ADRs (FL-122, FL-123).
- **The software development domain as an adapter** (FL-124). `softwareDevelopmentDomain` moves out of `graph-rag` into `packages/adapters`, behind the `Domain` type. The composition root chooses the domain and passes it in.
- **A Postgres store in `packages/storage`** ([ADR 0039](../../architecture/adr/0039-the-postgres-store-lives-in-packages-storage.md)): its schema and migrations (FL-125), its commit with a lock on the namespace ([ADR 0040](../../architecture/adr/0040-a-postgres-commit-holds-a-lock-on-its-namespace.md), FL-126), its reads (FL-127), and its two lanes, with the whole contract suite passing (FL-128).
- **The HTTP API on Postgres** (FL-129).
- **The timeline scenarios, the retrieval eval and the benchmark run on Postgres**, with their figures recorded beside SQLite's (FL-130), and a review of the epic.

## Out of scope

- MCP over HTTP, row-level security, and private deployment. The owner left them out on 2026-11-29.
- Moving data from a SQLite file to Postgres.
- Changing what a use case does, or what the API does.
- Replacing SQLite, which stays the default for coding agents ([ADR 0005](../../architecture/adr/0005-sqlite-first-with-hand-written-sql.md)).
- PostgreSQL older than 18, or pgvector older than 0.8.7.

## Boundaries and constraints

- **Dependencies point inward** ([ADR 0003](../../architecture/adr/0003-dependencies-point-inward-with-manual-injection.md), [`SYSTEM-BOUNDARIES.md`](../../architecture/SYSTEM-BOUNDARIES.md)). `packages/adapters` imports `core` only.
- **`MemoryStore` does not change shape for Postgres.** If the Postgres store needs a change to the interface, that is a new ADR.
- **Both stores enforce the same rules**, and the contract suite is where that is shown ([`data.md`](../../../.claude/rules/data.md), [`testing.md`](../../../.claude/rules/testing.md)).
- **The time filter stays inside each lane**, applied before the limit ([ADR 0017](../../architecture/adr/0017-rank-fusion-in-typescript-with-time-filtering-in-each-lane.md)).
- **Hand-written SQL, no ORM, bound parameters, each statement prepared once** ([`data.md`](../../../.claude/rules/data.md)).
- **Every Postgres fact used is confirmed** in [`postgres.md`](../../research/technical/postgres.md) or [`spikes/postgres`](../../../spikes/postgres/README.md).

## Dependencies

| Epic | Why |
|---|---|
| [EPIC-03](EPIC-03.md) | The storage contract suite and the SQLite migrations the Postgres baseline matches |
| [EPIC-07](EPIC-07.md) | The timeline scenarios, the retrieval eval and the benchmark, run again on Postgres |
| [EPIC-15](EPIC-15.md), [EPIC-16](EPIC-16.md), [EPIC-17](EPIC-17.md) | The HTTP API, callers, the read log, annotations, merge proposals and the caller of a change set, which the Postgres store must also hold |

## Deliverables

- `softwareDevelopmentDomain` in `packages/adapters`, and `graph-rag` free of domain names.
- `openPostgresMemoryStore` in `packages/storage`, with `migrations-postgres/`.
- The contract suite running against three stores, and in CI's Linux jobs on PostgreSQL 18.
- `apps/api` on Postgres when it is given a database address.
- The figures of the scenarios, the eval and the benchmark on Postgres.

## Success criteria

- In CI, the storage contract suite runs against the Postgres store and every case passes, including the case in which two connections try to commit conflicting facts and exactly one succeeds.
- A search of `packages/graph-rag` and `packages/core` for the entity types and predicate names of the software development domain finds none outside test data.
- A smoke test starts `apps/api` on Postgres, records a fact through a route, restarts the process, and recalls the fact through a route.
- The timeline scenarios give the same results on Postgres as on SQLite, and the eval's and the benchmark's figures on Postgres are recorded.

## Open decisions

None. The owner decided the design on 2026-11-29 (FL-123). The decisions EPIC-10 listed before then were settled so:

| Decision | Settled |
|---|---|
| The single-value rule in Postgres | A query inside the commit, under a lock on the namespace ([ADR 0040](../../architecture/adr/0040-a-postgres-commit-holds-a-lock-on-its-namespace.md)). A partial `WITHOUT OVERLAPS` constraint is not possible (Q-67, closed) |
| The versions | PostgreSQL 18 and pgvector 0.8.7 only (ADR 0039, 3) |
| The driver and a pool | `pg` 8.23.1, one pool per store (ADR 0039, 2) |
| The vector scan | Exact, with no index (ADR 0039, 7) |
| The keyword lane's ranking | `ts_rank_cd` with the `simple` configuration; the eval decides whether the lane weights change (ADR 0039, 7; Q-69). `ts_rank` from EPIC-18 ([ADR 0041](../../architecture/adr/0041-postgres-lanes-choose-their-facts-before-reading-them.md)) |
| `Timestamp` and `timestamptz` | Confirmed to round trip (ADR 0039, 8) |
| Where the contract suite lives | Where it is, in `packages/storage` (ADR 0039, 1) |
| Postgres for `pnpm check` | A database named by `KRONOMIND_TEST_POSTGRES_URL`; CI's Linux jobs give one (ADR 0039, 6) |
| Moving data from SQLite | Not in this epic |
| The HTTP framework, callers, read auditing | Done in [EPIC-15](EPIC-15.md) |
| MCP over HTTP; private deployment and row-level security | Out of this epic |
| Where the LLM client and the embedder live | The embedder moved to `packages/embedder` in FL-107; `apps/api` calls no LLM |

## Review

On 2026-12-22, after FL-130, the `code-review` skill reviewed everything since `793ce2b` on two axes, standards and spec, each by an agent with a fresh context. The owner had accepted the author's recommendations in advance.

- **Fixed** (`f26c4e3`, `5d18886`, `2f4c9a3`, `e1a9c6d`, `99b0068`, `c2fadca`, `cd51df3`):
  - a person could not create a caller, list the read log or decide a proposal for an API on Postgres, because every command opened SQLite; those four commands now open the API's Postgres database, every other mode refuses it, and the success criterion's two processes were run by hand;
  - SQL outside `packages/storage`, against "Keep SQL in `packages/storage`": the apps dropped schemas and gathered statistics with their own `pg`; storage now exports `analyzePostgresSchema` and `dropPostgresSchema`, and the apps no longer depend on `pg`;
  - `read-dependency-version.ts` named `pins_version` inside `graph-rag`; it moved into `adapters`, and FL-124's evidence, which missed it, is corrected;
  - the Postgres tests checked the triggers of five tables; they now check every trigger the baseline holds, 42 tests;
  - a duplicate identifier written by another connection between a check and an insert answered `storage_failed` outside a commit; every write now answers `already_exists` for it, as the commit did;
  - the Postgres queries of archivings and of a caller's tokens now filter on the namespace;
  - functions with more than two arguments take an object or one commit scope; `change-audit.ts` became `auditEntryOf` and `refusal.ts`; the caller and read-record mappers and the limit refusal are shared by both stores; the evals share one SQLite opener; the commit's statement helper and a variable of `main.ts` have clear names; one options type opens Postgres;
  - `data.md`, the rules' only copy, now describes the Postgres commit, connection, migrations and vector search;
  - FL-125's evidence said three rules were broken by hand for two; the benchmark's first-run figures now agree between EPIC-10 and the research document; Q-93 now says that the scan being most of the benchmark's time is likely, not shown.
- **Not pursued, with the reason:**
  - the Postgres commit and reads repeat the SQLite store's control flow, because a SQLite commit runs in a synchronous transaction that an async one cannot share;
  - `queryRows`, `runStatement` and `found` take the connection, the statement and its values, as node-postgres's `query` takes a text and its values; an object would only wrap them;
  - `refusal.ts` exports the class and the function that throws it, which are one thing;
  - `fact_embedding` and `fact_source` have no namespace column, so their queries filter through the fact, as in SQLite;
  - the test helpers count schemas in module state, which is test bookkeeping and no use case's dependency;
  - the error-message idiom `cause instanceof Error ? cause.message : String(cause)` is the repository's, in both stores;
  - the figures are in `postgres.md` and here, not in `evaluation.md`, which is research on other systems; TESTING.md points to them;
  - the API's smoke test reopens the store in one process; the process restart is the hand run above, because `pnpm check` may not download the embedding model.
- **CI:** the job `check on Postgres` passed in every run from 305 to 311. Runs 305 to 309 each had one or two macOS jobs cancelled after fifteen minutes with no step, so no macOS runner was found; every other job of them passed. Runs 310 (`2651db6`) and 311 (`5d18886`, with the commands' fix) passed every job on Linux and macOS. Run 312, with the review's refactors, was queued when this was written.

## Work items

| ID | Title | Phase | Depends on | Status |
|---|---|---|---|---|
| FL-122 | PostgreSQL 18, pgvector and node-postgres read in primary sources and a spike | 4 | None | Completed |
| FL-123 | ADRs: the Postgres store, and its lock on a namespace | 4 | FL-122 | Completed |
| FL-124 | The software development domain as a domain adapter | 4 | None | Completed |
| FL-125 | The Postgres store's connection, schema and migrations | 4 | FL-123 | Completed |
| FL-126 | The Postgres commit | 4 | FL-125 | Completed |
| FL-127 | The Postgres reads | 4 | FL-126 | Completed |
| FL-128 | The Postgres lanes, and the whole contract suite on Postgres | 4 | FL-127 | Completed |
| FL-129 | The HTTP API on Postgres | 4 | FL-128 | Completed |
| FL-130 | The scenarios, the retrieval eval and the benchmark on Postgres | 4 | FL-128 | Completed |

### FL-122: PostgreSQL 18, pgvector and node-postgres read in primary sources and a spike

| | |
|---|---|
| Status | Completed |
| Phase | 4 |
| Depends on | None |
| Requirements | REQ-32 |
| Components | `docs/research/technical/`, `spikes/postgres` |

**Objective.** Confirm the versions, the driver and the Postgres behaviour the design relies on.

**Background.** EPIC-10's open decisions, Q-67 and Q-69.

**Outcome.** A research document and a spike, with labelled findings.

**Scope.**
- The versions in the PostgreSQL apt repository and on Docker Hub; `pg` and `postgres` on the npm registry; node-postgres's documentation.
- A spike on PostgreSQL 18: time round trips, a partial constraint, a lock per namespace, the keyword lane, the cosine distance.

**Non-goals.**
- A design: FL-123.

**Functional requirements.**
1. Each finding has its source, its access date and a confidence label.

**Technical requirements.**
- The format of the other research documents and spikes.

**Constraints.**
- [`engineering-principles.md`](../../../.claude/rules/engineering-principles.md), "Accuracy".

**Acceptance criteria.**
- [x] The document and the spike exist, and what was not verified is listed.

**Validation.** Review of the document and the spike's output.

**Completion evidence.** The commits and the spike's output.

**Recorded evidence.** Done on 2026-11-29 in a cloud session on Linux x64 with Node.js 22. PostgreSQL 18.7 and pgvector 0.8.7 were installed from the PostgreSQL apt repository, following its page for Ubuntu, with the signing key's fingerprint checked against it. [`postgres.md`](../../research/technical/postgres.md) holds the findings, and [`spikes/postgres`](../../../spikes/postgres/README.md) passed every check. It closes Q-67 for PostgreSQL 18 and answers part of Q-69.

### FL-123: ADRs: the Postgres store, and its lock on a namespace

| | |
|---|---|
| Status | Completed |
| Phase | 4 |
| Depends on | FL-122 |
| Requirements | REQ-32 |
| Components | `docs/architecture/` |

**Objective.** Record the decisions of `grilling` round 1.

**Background.** FL-122.

**Outcome.** Accepted ADRs 0039 and 0040.

**Scope.**
- Both ADRs, listed in `DECISIONS.md`.

**Non-goals.**
- Any code.

**Functional requirements.**
1. Each ADR names the alternatives rejected.

**Technical requirements.**
- The format of the other ADRs.

**Constraints.**
- [`domain-modeling`](../../../.claude/skills/domain-modeling/SKILL.md).

**Acceptance criteria.**
- [x] ADRs 0039 and 0040 are accepted by the owner.

**Validation.** Review by the owner.

**Completion evidence.** The commits.

**Recorded evidence.** Settled by the owner on 2026-11-29 in `grilling` round 1, by accepting the author's nine recommendations: the three-part scope; the store inside `packages/storage`; a lock per namespace; PostgreSQL 18 and pgvector 0.8 only; a database given by a variable, with CI's Linux jobs giving one; an exact vector scan; Postgres's own ranking; `timestamptz`; the driver chosen by research. The author then took the remaining choices in advance, and [ADR 0039](../../architecture/adr/0039-the-postgres-store-lives-in-packages-storage.md) and [ADR 0040](../../architecture/adr/0040-a-postgres-commit-holds-a-lock-on-its-namespace.md) record them for the owner's review: `pg` 8.23.1 with a pool and named statements; a baseline migration numbered 0019; a schema per store, which isolates tests; the variable `KRONOMIND_TEST_POSTGRES_URL`; the image `pgvector/pgvector:0.8.7-pg18`; the `simple` configuration; read committed isolation; a duplicate identifier refused by the primary key.

### FL-124: The software development domain as a domain adapter

| | |
|---|---|
| Status | Completed |
| Phase | 4 |
| Depends on | None |
| Requirements | REQ-31 |
| Components | `packages/adapters`, `packages/graph-rag`, `apps/mcp-server` |

**Objective.** Move the software development domain out of `graph-rag`.

**Background.** REQ-31; EPIC-10's plan before 2026-11-29, which called this decided.

**Outcome.** `graph-rag` holds no entity type or predicate name of its own.

**Scope.**
- `softwareDevelopmentDomain` and what belongs to it move into `packages/adapters`.
- Every composition root and test imports it from there.

**Non-goals.**
- Changing the domain.

**Functional requirements.**
1. Every tool and command behaves as before.

**Technical requirements.**
- A search of `packages/graph-rag/src` and `packages/core/src` for the domain's entity types and predicate names finds none outside test files.

**Constraints.**
- [`architecture.md`](../../../.claude/rules/architecture.md).

**Acceptance criteria.**
- [x] The search finds none.
- [x] `pnpm check` passes.

**Validation.** The search and `pnpm check`.

**Completion evidence.** The commits, the search and the `pnpm check` output.

**Recorded evidence.** Done on 2026-11-29 in a cloud session on Linux x64 with Node.js 22, in `28250b3` and `2517e10`. The domain moved with what is its own: `EXACT_NAME_ENTITY_TYPES`, `PATH_VALUED_PREDICATES` and `findSymbolNames`, and the code base map of FL-084 (`recordCodebaseMap` and `readDeclarations`), which records the domain's `defined_in` facts about `symbol` entities. Thirty files of the two apps and of `adapters` now import them from `@kronomind/adapters`. Two tests of `graph-rag`, of extraction and of feedback, use a small domain of their own, as test data, because `graph-rag` may not import `adapters`. The search of `packages/graph-rag/src` and `packages/core/src`, outside `.test.ts` files, for the domain's five entity types and nine predicates found, besides three lines in test helpers of `core` (`create-test-deps.ts`, `proposal-test-memory.ts` and `merge-proposal-test-memory.ts`), `read-dependency-version.ts` in `graph-rag`, which names `pins_version`; this evidence first missed it, and the review moved that file into `adapters` too (`c2fadca`). The search now finds only the word "decision" in an English comment. What differs from the work item as written: the extraction instructions still name a repository as the subject of "we" (FL-078), which would need a change to `remember`'s input. A first run of Biome with `--write` sorted the imports of about sixty untouched files; those changes were undone. The spike's example address held a user and a password, which the repository's secret check refuses, so `ce606d1` moved them to `PGUSER` and `PGPASSWORD`; CI on the commits before it fails that check. `pnpm check`: format and lint clean, with the existing info; types clean; `Test Files  173 passed (173)`, `Tests  1674 passed (1674)`.

### FL-125: The Postgres store's connection, schema and migrations

| | |
|---|---|
| Status | Completed |
| Phase | 4 |
| Depends on | FL-123 |
| Requirements | REQ-32 |
| Components | `packages/storage`, `.github/workflows/ci.yml` |

**Objective.** Open a Postgres store on a migrated schema.

**Background.** ADR 0039, 2 to 6.

**Outcome.** `openPostgresMemoryStore` opens a pool on a schema and applies `migrations-postgres/` in order, once.

**Scope.**
- `pg` and `@types/pg` in the catalog, each with its reason.
- `migrations-postgres/0019_baseline.sql`: every table, index, check and trigger of the SQLite schema, translated as `SCHEMA.md` says.
- The migration runner, and the refusal of a database whose embedding model or size differs.
- The variable `KRONOMIND_TEST_POSTGRES_URL`, a helper that opens a store in a new schema for a test, and the CI service container.

**Non-goals.**
- The commit and the reads: FL-126 and FL-127.

**Functional requirements.**
1. Opening a new schema applies the baseline; opening it again applies nothing.
2. The triggers refuse what SQLite's refuse.

**Technical requirements.**
- Adapter tests for the runner and the triggers, run when a database is given.

**Constraints.**
- [`data.md`](../../../.claude/rules/data.md), "Migrations".

**Acceptance criteria.**
- [x] The adapter tests pass on PostgreSQL 18, locally and in CI.
- [x] Without a database, `pnpm check` passes and says that Postgres was not tested.

**Validation.** The adapter tests and `pnpm check`.

**Completion evidence.** The commits, the CI run and the `pnpm check` output.

**Recorded evidence.** Done on 2026-12-22 in a cloud session on Linux x64 with Node.js 22, against PostgreSQL 18.7 and pgvector 0.8.7 installed from the PostgreSQL apt repository, test-first with the `tdd` skill. The owner accepted the author's recommendations in advance, so the seams were the author's: the Postgres adapter tests, the contract suite, and the HTTP API. Commits `2dcb4f2`, `75be6b8`, `be4cb17`, `27bc51e` and `9e38f30`. The baseline translates the final SQLite schema, dumped from `sqlite_schema` after migration 0019: twenty tables, their indexes and checks, and every trigger with the same message, using a `WHEN` condition where SQLite's needs no subquery and a function where it does. Each table with rows of its own gets `seq`, an identity, in place of SQLite's `rowid`. A per-pool set of type parsers returns times in Kronomind's text form, JSON as text and `int8` as a number, so that both stores share their row mappers; every connection starts with `search_path` set to its schema and `public`, `TimeZone=UTC` and `DateStyle=ISO`. Eighteen adapter tests pass. Two rules were broken by hand, one at a time, and each made a test fail: the session lock while migrating (two opens of one new schema at once), and the statement check of the fact trigger. That second break first passed, because the test changed only the statement, which the trigger refuses anyway; a case that invalidates and edits together was added, and it failed when the check was removed. Without a database, `pnpm check` prints `The Postgres store is not tested: KRONOMIND_TEST_POSTGRES_URL names no database. CI tests it on Linux.` and skips those tests. In CI, runs 305 (`9e38f30`) and 306 (`fe7a9fd`, with the whole Postgres store) passed the new job `check on Postgres (ubuntu-24.04, Node 22)`; its job `check (macos-26, Node 26)` was cancelled after its fifteen minutes with no step and no log, which points to no runner being found, while the same check on macOS with Node 22 passed. What differs from the work item as written: the user and the password come from `PGUSER` and `PGPASSWORD`, because the repository's secret check refuses an address that holds them, which `ce606d1` fixed in the spike; the migration runner and the embedding-model refusal moved into modules both stores share.


### FL-126: The Postgres commit

| | |
|---|---|
| Status | Completed |
| Phase | 4 |
| Depends on | FL-125 |
| Requirements | REQ-32 |
| Components | `packages/storage` |

**Objective.** Apply a change set in Postgres as SQLite does.

**Background.** ADR 0040; [`SCHEMA.md`](../../architecture/SCHEMA.md), "How each change is written".

**Outcome.** `commit` applies every kind of change, writes its audit entries and its caller, and checks every rule, under the namespace lock.

**Scope.**
- Every kind of change, in one transaction on one client.
- The single-value rule, and the other checks inside the commit.

**Non-goals.**
- Reads other than those the commit needs.

**Functional requirements.**
1. A refused change set writes nothing.
2. Of two connections committing conflicting facts at once, exactly one succeeds.

**Technical requirements.**
- The contract cases that a commit and the reads of FL-127 cover.

**Constraints.**
- [`data.md`](../../../.claude/rules/data.md).

**Acceptance criteria.**
- [x] The commit's contract cases pass on Postgres, with FL-127.
- [x] `pnpm check` passes.

**Validation.** The contract suite and `pnpm check`.

**Completion evidence.** The commits and the `pnpm check` output.

**Recorded evidence.** Done on 2026-12-22 in a cloud session on Linux x64 with Node.js 22, against PostgreSQL 18.7 and pgvector 0.8.7 installed from the PostgreSQL apt repository, test-first with the `tdd` skill. The owner accepted the author's recommendations in advance, so the seams were the author's: the Postgres adapter tests, the contract suite, and the HTTP API. Commits `57a7332`, `d8209e3` and `678882a`. The commit is a port of the SQLite one, as async functions on one client, after `BEGIN` and the lock on the namespace (ADR 0040); each change's audit action and target and the refusal it throws are shared with SQLite in `change-audit.ts`. A primary-key violation from another namespace's commit answers `already_exists`. The contract suite's case for two stores commits one after the other, so it passed with the lock removed; `postgres-commit.test.ts` sends ten pairs of conflicting commits at once, each pair on its own namespace, and expects exactly one per pair to succeed. It passes with the lock, and failed three runs out of three without it. The lint now forbids `pg` wherever it forbids the SQLite driver; an import of `pg` in `core` failed it.


### FL-127: The Postgres reads

| | |
|---|---|
| Status | Completed |
| Phase | 4 |
| Depends on | FL-126 |
| Requirements | REQ-32 |
| Components | `packages/storage` |

**Objective.** Answer every read of `MemoryStore` in Postgres as SQLite does.

**Background.** [`SCHEMA.md`](../../architecture/SCHEMA.md), "The time predicate"; ADR 0034.

**Outcome.** The contract group "time, reads, commit and refusals" passes on Postgres.

**Scope.**
- Every read but the two lanes: facts, history, the audit log, entities, merges, callers, read records, usage, proposals, annotations.

**Non-goals.**
- The lanes: FL-128.

**Functional requirements.**
1. Every read that returns facts applies the whole time predicate and the access filter before its limit.

**Technical requirements.**
- The contract group runs against Postgres in `pnpm check` when a database is given.

**Constraints.**
- [`data.md`](../../../.claude/rules/data.md).

**Acceptance criteria.**
- [x] The group passes on Postgres.
- [x] `pnpm check` passes.

**Validation.** The contract suite and `pnpm check`.

**Completion evidence.** The commits and the `pnpm check` output.

**Recorded evidence.** Done on 2026-12-22 in a cloud session on Linux x64 with Node.js 22, against PostgreSQL 18.7 and pgvector 0.8.7 installed from the PostgreSQL apt repository, test-first with the `tdd` skill. The owner accepted the author's recommendations in advance, so the seams were the author's: the Postgres adapter tests, the contract suite, and the HTTP API. In `678882a`. The reads are a port of SQLite's, with a text array where SQLite binds a JSON array, and `COLLATE "C"` on every sort of text, because Postgres sorts by the database's collation where SQLite compares bytes. The contract group "time, reads, commit and refusals" passes on Postgres, all 131 cases. To show the suite really reached Postgres, the access predicate of the Postgres store alone was broken by hand: five cases failed (B2, B5, B6, B7 and D4), and none in the other stores.


### FL-128: The Postgres lanes, and the whole contract suite on Postgres

| | |
|---|---|
| Status | Completed |
| Phase | 4 |
| Depends on | FL-127 |
| Requirements | REQ-32 |
| Components | `packages/storage` |

**Objective.** Search by keyword and by vector in Postgres, and pass every contract case.

**Background.** ADR 0039, 7.

**Outcome.** Every group of the contract suite passes on Postgres, with none turned off.

**Scope.**
- The keyword lane on a `tsvector` of each statement; the vector lane as an exact scan.
- The single-value and namespace group, including two stores on one database.

**Non-goals.**
- An approximate index.

**Functional requirements.**
1. Each lane returns no fact outside the time filter and does not spend its limit on one.

**Technical requirements.**
- The registered counts are checked, as for SQLite.

**Constraints.**
- ADR 0017.

**Acceptance criteria.**
- [x] The whole suite passes on Postgres, locally and in CI.
- [x] `pnpm check` passes.

**Validation.** The contract suite, CI and `pnpm check`.

**Completion evidence.** The commits, the CI run and the `pnpm check` output.

**Recorded evidence.** Done on 2026-12-22 in a cloud session on Linux x64 with Node.js 22, against PostgreSQL 18.7 and pgvector 0.8.7 installed from the PostgreSQL apt repository, test-first with the `tdd` skill. The owner accepted the author's recommendations in advance, so the seams were the author's: the Postgres adapter tests, the contract suite, and the HTTP API. In `678882a`. The keyword lane uses one `phraseto_tsquery('simple', term)` per term, joined with OR, and orders by `ts_rank_cd`; the vector lane is an exact scan with `<=>`. Every group passes on Postgres with none turned off: 131, 42, 5 and 6 cases, checked by the registered counts. `pnpm check` with a database: `Test Files  176 passed (176)`, `Tests  1878 passed (1878)`; without one: `Test Files  173 passed | 3 skipped (176)`, `Tests  1674 passed | 20 skipped (1694)`.


### FL-129: The HTTP API on Postgres

| | |
|---|---|
| Status | Completed |
| Phase | 4 |
| Depends on | FL-128 |
| Requirements | REQ-32 |
| Components | `apps/api` |

**Objective.** Run the HTTP API on Postgres when it is given a database address.

**Background.** ADR 0039.

**Outcome.** `apps/api` opens the Postgres store when `KRONOMIND_POSTGRES_URL` is set, and SQLite otherwise.

**Scope.**
- The composition root, its README, and a smoke test on Postgres.

**Non-goals.**
- The MCP server on Postgres.

**Functional requirements.**
1. A fact recorded through a route is recalled through a route after the process restarts.

**Technical requirements.**
- The smoke test runs when a database is given.

**Constraints.**
- [`architecture.md`](../../../.claude/rules/architecture.md): only the composition root names a store.

**Acceptance criteria.**
- [x] The smoke test passes on PostgreSQL 18.
- [x] `pnpm check` passes.

**Validation.** The smoke test and `pnpm check`.

**Completion evidence.** The commits and the `pnpm check` output.

**Recorded evidence.** Done on 2026-12-22 in a cloud session on Linux x64 with Node.js 22, against PostgreSQL 18.7 and pgvector 0.8.7 installed from the PostgreSQL apt repository, test-first with the `tdd` skill. The owner accepted the author's recommendations in advance, so the seams were the author's: the Postgres adapter tests, the contract suite, and the HTTP API. Commits `aa15612` and `dfbc093`. `KRONOMIND_POSTGRES_URL`, with `KRONOMIND_POSTGRES_SCHEMA`, puts the API on Postgres; it is refused together with `KRONOMIND_DB`. The smoke test records a fact through `POST facts`, closes the store, opens a new store and app on the same schema, and recalls the fact through `GET recall`: now, and not as of a date before it was true, nor known at a date before it was recorded. What differs from the work item as written: the test does not start the process, because `main.ts` loads the real embedding model, which `pnpm check` may not download. `main.ts` was started once by hand on Postgres: it printed `listening on http://127.0.0.1:8799, domain software_development, on Postgres. Not for patient data.`, answered a request with no token with 401, and recorded one migration in its schema. The review found that a person could not create a caller for an API on Postgres, because every command of the MCP server opened SQLite; `f26c4e3` lets the `callers`, `reads`, `proposals` and `annotations` commands open the API's Postgres database, and every other mode refuses it. With that, the success criterion was run by hand with real processes and the real embedding model: `callers add` created an invented caller on Postgres, one API process recorded a fact through `POST facts` (201), it was stopped, a second process recalled the fact through `GET recall` (200), and the read log held both requests. `pnpm check` after the review: with a database, `Test Files  179 passed (179)`, `Tests  1919 passed (1919)`; without one, `Test Files  174 passed | 5 skipped (179)`, `Tests  1679 passed | 56 skipped (1735)`.


### FL-130: The scenarios, the retrieval eval and the benchmark on Postgres

| | |
|---|---|
| Status | Completed |
| Phase | 4 |
| Depends on | FL-128 |
| Requirements | REQ-32 |
| Components | `apps/mcp-server/evals` |

**Objective.** Measure the Postgres store as the SQLite store is measured.

**Background.** EPIC-07; Q-69.

**Outcome.** The figures on Postgres, recorded beside SQLite's.

**Scope.**
- The timeline scenarios, the retrieval eval and the benchmark, each able to run on Postgres.

**Non-goals.**
- Tuning Postgres.

**Functional requirements.**
1. The timeline scenarios give the same results on both stores.

**Technical requirements.**
- The runs are recorded in the evaluation documents with their date and machine.

**Constraints.**
- [`TESTING.md`](../../architecture/TESTING.md).

**Acceptance criteria.**
- [x] The figures are recorded, and any difference is explained.

**Validation.** The recorded runs.

**Completion evidence.** The commits and the outputs.

**Recorded evidence.** Done on 2026-12-22 in a cloud session on Linux x64 (an Intel Xeon at 2.30 GHz, 4 cores) with Node.js 22.23.5, against PostgreSQL 18.7 and pgvector 0.8.7 on the same machine, in `72b9dc8`, `6f13639`, `ccdf1e9` and `bac7675`. A scenario, the retrieval eval and the benchmark each take the store to open, SQLite unless told otherwise; `openThrowawayPostgresStore` gives each a new schema and drops it.

- **The timeline scenarios:** `scenarios-on-postgres.test.ts` runs each of the eleven from its recordings on SQLite and on Postgres and expects equal results; all eleven are equal. With the time filter of the Postgres `listFacts` removed by hand, five differed, so the comparison can fail. A break of the vector lane's time filter changed no scenario, because the fake embedder gives the vector lane little weight in their answers; the contract suite's V cases cover it.
- **The retrieval eval:** with the default lane weights, Postgres gives recall@1 0.825, recall@5 0.912 and MRR@10 0.854, against 0.825, 0.887 and 0.849 on SQLite. The keyword lane alone is weaker on Postgres (0.425 against 0.500 at recall@1), the vector lane alone the same. The weights stay, and Q-69 is closed. The whole table is in [`postgres.md`](../../research/technical/postgres.md), 4.
- **The benchmark:** a first run measured Postgres right after the load, before it had statistics, and missed the budget at 10,000 facts (p95 219.6 ms). The cause was plans for one row where there were 7,000; `bac7675` runs `ANALYZE` after the load, as autovacuum does in a database in use. Measured so: recall p95 123.6 ms at 10,000 facts (budget 150, met) and 815.3 ms at 100,000 (budget 500, missed); `record_fact` p95 3.9 and 6.3 ms (budget 50, met). SQLite on the same run: 56.4 and 383.0 ms, 1.3 and 2.3 ms, all met. A profile of one recall at 100,000 facts gave about 250 ms to the vector lane's exact scan. Whether an approximate index should replace it is Q-93, for the owner; ADR 0039 left the index waiting for this measurement.

What differs from the work item as written: the benchmark on Postgres measures recall and `record_fact` only, since `remember` and the server start are of the MCP server, which runs on SQLite; `remember` was not measured on either store, because no API key was set. The macOS check jobs of CI runs 305 and 306 were cancelled after fifteen minutes with no step and no log, while the Linux jobs and the Postgres job passed; this points to no macOS runner being found, not to the code.
