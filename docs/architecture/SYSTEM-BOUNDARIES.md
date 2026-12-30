# System boundaries

Which package may import which, how that is enforced, and what each package's public API contains.

## Import rules

| Package | May import | Must not import |
|---|---|---|
| `@kronomind/core` | `zod` | Any other `@kronomind` package. Any database, LLM, embedding or MCP library. A test framework, in its source files |
| `@kronomind/graph-rag` | `@kronomind/core`, `zod` | `@kronomind/storage`, `@kronomind/maintenance`, `@kronomind/adapters`. Any database, LLM, embedding or MCP library |
| `@kronomind/storage` | `@kronomind/core`, `better-sqlite3`, `sqlite-vec`, `pg` | `@kronomind/graph-rag`, `@kronomind/maintenance`, `@kronomind/adapters`. Any LLM, embedding or MCP library |
| `@kronomind/maintenance` | `@kronomind/core`, `zod` | `@kronomind/storage`, `@kronomind/graph-rag`, `@kronomind/adapters`. Any database, LLM, embedding or MCP library |
| `@kronomind/adapters` | `@kronomind/core`, `@kronomind/graph-rag`, `zod` | `@kronomind/storage`, `@kronomind/maintenance`. Any database, LLM, embedding or MCP library. No other package imports it but the two apps ([ADR 0026](adr/0026-healthcare-proof-before-phase-4.md)) |
| `@kronomind/embedder` | `@kronomind/core`, the embedding library | Every other `@kronomind` package. Any database, LLM, MCP or HTTP library |
| `@kronomind/llm` | `@kronomind/core`, the Anthropic SDK, `zod` | Every other `@kronomind` package. Any database, embedding, MCP or HTTP library |
| `@kronomind/transport-json` | `@kronomind/core`, `@kronomind/graph-rag`, `zod` | `@kronomind/storage`, `@kronomind/maintenance`, `@kronomind/adapters`, `@kronomind/embedder`. Any database, LLM, embedding, MCP or HTTP library |
| `apps/mcp-server` | Every `@kronomind` package, the MCP SDK, `zod` | Nothing is forbidden, but it holds no rules about facts |
| `apps/api` | Every `@kronomind` package, Hono and its Node.js server, `zod` | Nothing is forbidden, but it holds no rules about facts |

```
apps/mcp-server ──► graph-rag ─────► core ◄── storage
     │  │                             ▲          ▲
     │  └──────► maintenance ─────────┘          │
     └───────────────────────────────────────────┘
```

`adapters` holds the domain adapters, one module per domain, from the healthcare proof on ([ADR 0026](adr/0026-healthcare-proof-before-phase-4.md)). It sits beside `maintenance` in the drawing: the app imports it, and it imports `core` and `graph-rag`. From FL-124 it holds the software development domain too, so that `graph-rag` knows no domain (REQ-31).

`embedder` holds the local `Embedder`, and `transport-json` the JSON shapes that both apps read and answer with: a fact's input and output, a recall, a fact's history. Each moved out of `apps/mcp-server` when `apps/api` became their second user (FL-107). The graph-rag, maintenance and storage packages may not import either.

`maintenance` is product 2. It changes memory only through the fact operations in `core`, so it cannot import the storage adapter at all.

Two further rules:

- Packages import each other by package name, `@kronomind/core`, never by a relative path that leaves the package and never through a path alias.
- A package is imported only through its `src/index.ts`. Nothing reaches into another package's files.

## How the rules are enforced

Three mechanisms, so that a forbidden import fails without anyone remembering the rule.

1. **Declared dependencies.** Each `package.json` lists only what the table allows. pnpm does not make an undeclared workspace package resolvable, so `import '@kronomind/storage'` inside `core` fails the type check and fails at run time. This was run in the no-build setup ([toolchain research](../research/technical/toolchain.md)).
2. **Lint.** Planned: a lint rule per package forbids importing the packages and libraries in the "must not import" column, and forbids deep imports into another package. This catches the case where someone adds a dependency to `package.json` to make an import work.
3. **One public entry.** Each `package.json` exports only its `index.ts`. No package has a second entry.

The lint rules were run in the scaffold on 2026-11-14, in the no-build workspace: a forbidden import in each of the three packages, a forbidden import with its dependency declared, a deep import by package name and a deep import by relative path each failed the check, and each was then removed. The recorded output is in work item [FL-001](../roadmap/epics/EPIC-01.md). The rules for `maintenance` were run the same way on 2026-11-16: an import of `@kronomind/storage`, of `@kronomind/graph-rag`, of `better-sqlite3` and a deep import from inside it, and an import of it from `graph-rag` and from `storage`, each failed the check. The recorded output is in work item [FL-040](../roadmap/epics/EPIC-08.md). The rules for `adapters` were run the same way on 2026-11-28: an import of `@kronomind/storage` from it, and an import of it from `graph-rag`, each failed the check (FL-091, [EPIC-13](../roadmap/epics/EPIC-13.md)).

## Public API of each package

Each package exports only what another package needs. Everything else stays private to the package. There are no barrel files inside a package: `src/index.ts` is the only file that re-exports.

### `@kronomind/core`

| Group | Exports |
|---|---|
| Result | `Result`, its two halves `Success` and `Failure`, `ok`, `err`, `ERROR_CODES`, `ErrorCode`, `KronomindError` |
| Schemas and types | The Zod schemas and derived types for `Timestamp`, `Entity`, `Fact`, `FactObject`, `Source`, `Trigger`, `Operation`, `ReasonCode`, `AuditAction`, `AuditEntry`, `TimeFilter`, `Domain`, `PredicateDefinition`, `ChangeSet`, `Change`, `CommitReceipt`, `FactWithSources` |
| Time | `toTimestamp`, `parseDateInput`, and the two pure functions every store shares: `matchesTimeFilter`, the time predicate, and `periodsOverlap`, the test behind the single-value rule |
| Names | `normaliseEntityName`, so that every store matches entity names the same way |
| Correction policy | `CorrectionPolicy` and `chooseCorrectionPolicy`, which says which policy applies to the facts of a predicate (FL-146, ADR 0046) |
| Value rules and days, phase 6 | `findValueProblem` and `describeValueRule` (FL-156, ADR 0050); `calendarDayIn`, `isTimeZone`, `isCalendarDate`, `DEFAULT_TIME_ZONE` and `CalendarDay` (FL-157); `listUnfinishedEntities`, with `UnfinishedEntity`, which the use case `listDue` and the late report of `maintenance` share (FL-159, ADR 0051) |
| Interfaces | `MemoryStore`, `LlmClient`, `Embedder` |
| Fact operations, phase 1 | `recordFacts`, `invalidateFact`, `endFact`, `findConflictCandidates`, with `OperationDeps`, `ChangeContext`, `NewSource`, `NewEntity`, `NewFact`, `FactDraft` |
| Fact operations, phase 2 | `reviseValidTime`, with `ReviseValidTimeInput` and `ValidTimeRevision`; `adjustConfidence`, with `AdjustConfidenceInput`; `recordFeedback`, with `RecordFeedbackInput`; `purgeContent`, with `PurgeContentInput`, and `PURGED_MARKER`; since FL-154 `purgeEntity` and `planEntityPurge`, with `PurgeEntityInput`, `PlanEntityPurgeInput` and `EntityPurgePlan`; `createNameFinder`, `textsOfProposal` and `NameMentions`, so that every store finds a name in the same way |
| Fact operations, phase 3 | `mergeEntities`, with `MergeEntitiesInput`, `undoEntityMerge`, with `UndoEntityMergeInput`, and `EntityMerge`; `FactUsage`, the usage that `MemoryStore.recordFactUsage` writes |
| Conflict judge, phase 2 | `ConflictJudge`, `ConflictJudgeInput`, `ConflictVerdict`, `JUDGE_CANDIDATE_LIMIT` |
| Feedback responder, phase 2 | `FeedbackResponder`, and `FeedbackFollowUp`, what it did (FL-060) |
| Callers, phase 4 | `Caller`, `CallerToken` and their schemas, and `digestToken`, the SHA-256 a token is stored and found by (FL-106) |
| Merge proposals, phase 6 | `EntityMergeProposal` and its schema; `proposeEntityMerge`, with `ProposeEntityMergeInput`, `approveEntityMergeProposal` and `rejectEntityMergeProposal` (FL-117, ADR 0037) |
| Annotations, phase 6 | `Annotation`, its schema and `ANNOTATION_KINDS`; `recordAnnotation`, with `RecordAnnotationInput` (FL-115, ADR 0036) |
| Access, phase 4 | `AccessLabel` and its schema; `ReadAccess`, what a read may return; `canReadSource` and `canReadFact`, the rule of ADR 0031 that the in-memory store applies and the SQLite store writes once in SQL, and `readAccessOf`, a caller's labels (FL-108) |
| Read log, phase 4 | `ReadRecord`, `ReadKind`, `ReadOutcome`, their schemas and `READ_KINDS` (FL-109, ADR 0032) |
| Paged read | `readAllEntities`, every entity of a namespace, for the merge proposals of `graph-rag` and the duplicate job of `maintenance` |
| Test helpers | `createInMemoryStore`, `createFakeEmbedder`, `createScriptedLlm`, `createTestDeps`, `withPredicatePolicy`, which gives one predicate of a domain a correction policy of its own (FL-146), and `createTestCaller`, an invented caller stored so that its reads can be recorded (FL-109) |

The test helpers are ordinary exports of the one `index.ts`. They import no test framework, so nothing in `core`'s source does. The operations of phases 2 and 3 in [`INTERFACES.md`](INTERFACES.md) are added to this list in their phase.

### `@kronomind/graph-rag`

| Group | Exports |
|---|---|
| Use cases | `remember`, `recordStructuredFacts`, `changeFact`, `recall`, `getFactHistory`, and from phase 2 `giveFeedback`, with their input and output types; from phase 4 `listPendingProposals`, with `PendingProposal`, which records a caller's read as `recall` and `getFactHistory` do (FL-109); from phase 6 `listDue`, with `DueListResult` (FL-159) |
| Secret check, phase 3 | `checkForSecrets`, with `CheckedField`: the check of FL-022, passed by the composition root to the LLM verification rung of `@kronomind/maintenance`, which may not import this package, so that no file it matches is sent to the LLM (FL-051) |
| Retrieval eval | `recallWithSettings`, with `RecallSettings` and `DEFAULT_RECALL_SETTINGS`: recall with explicit lane weights, lane list length and fusion constant, for the eval in `apps/mcp-server/evals/` (FL-033) |

Rank fusion and entity resolution are internal.

### `@kronomind/adapters`

| Group | Exports |
|---|---|
| Domains | `KNOWN_DOMAINS`, the domains both apps can run under, by name (FL-150). `customerSupportDomain` (FL-150). `personalBusinessDomain` (FL-158). `softwareDevelopmentDomain`, with `EXACT_NAME_ENTITY_TYPES`, `PATH_VALUED_PREDICATES` and `findSymbolNames` (FL-071), and the verification job's `readDependencyVersion` and `describeDependencyVersion` (FL-062), moved from `graph-rag` in FL-124 and its review; `healthcareDomain`, for a proof on invented data only (FL-091) |
| Code base map | `recordCodebaseMap`, with `CodebaseReader`, `CodebaseMapCounts` and `MAP_FILE_SIZE_LIMIT`, and `readDeclarations`, `isMappedSourcePath` and `Declaration` (FL-084), moved from `graph-rag` in FL-124 because they record the software development domain's `defined_in` facts |
| FHIR import | `importFhirResources`, with `ImportFhirResourcesInput`, `FhirImportEntry` and `FhirImportOutcome` (FL-092) |

### `@kronomind/storage`

| Group | Exports |
|---|---|
| Adapter | `openSqliteMemoryStore(options)`, which returns a `Result<MemoryStore>` after applying pending migrations. The options are the file path and the embedding model's name and dimensions |
| Postgres adapter, phase 4 | `openPostgresMemoryStore(options)`, with `PostgresMemoryStoreOptions`, which returns a `Promise<Result<MemoryStore>>` after bringing its schema up to date: the database's address, the schema, `public` if none is given, and the embedding model's name and dimensions ([ADR 0039](adr/0039-the-postgres-store-lives-in-packages-storage.md)) |
| Purge, phase 2 | `clearFreedPages(path)`, which runs `VACUUM` and `wal_checkpoint(TRUNCATE)` on a file after a purge, with no store open on it, and says whether the checkpoint finished; `clearPurgedPostgresRows({ connectionString, schema })` with `UnfinishedTable`, which does the same for a schema of a Postgres database and names each table that may still hold purged text (FL-149) |
| Test database | `createThrowawayPostgresDatabase(connectionString)` with `ThrowawayPostgresDatabase`: a Postgres database of its own for one test, which can search its files for a text (FL-149). It needs a superuser |

The SQL, the migration runner and the row mappers are internal. So is the storage contract suite, `describeMemoryStoreContract`: this package runs it against the in-memory store from `core`, the SQLite adapter and the Postgres adapter, which both live here so that the SQL stays in one package (ADR 0039).

### `@kronomind/maintenance`

| Group | Exports |
|---|---|
| Conflict judge | `judgeConflicts`, with `JudgeConflictsDeps`: it implements `ConflictJudge` from `core` (FL-041) |
| Feedback responder | `actOnFeedback`, which implements `FeedbackResponder` from `core`, and its two steps `FEEDBACK_CONFIDENCE_RAISE` and `FEEDBACK_CONFIDENCE_DROP` (FL-060) |
| Late report, phase 6 | `reportLateEntities` (FL-159) |

Its prompt and the schema of the model's answer are internal. It builds no `ChangeSet`, calls no `MemoryStore.commit` and contains no SQL: every change it makes is a call to a fact operation in `core`.

### `@kronomind/embedder`

| Group | Exports |
|---|---|
| Embedder | `createLocalEmbedder`, with `LocalEmbedderOptions`: the local embedding model behind `Embedder` from `core` (FL-026, moved in FL-107) |

### `@kronomind/llm`

| Group | Exports |
|---|---|
| LLM client | `createAnthropicLlmClient`, `createAnthropicMessageSender` and `DEFAULT_LLM_MODELS`, with `AnthropicLlmClientDeps`, `LlmCallReport`, `LlmModelMap` and `SendAnthropicMessage`: the Anthropic client behind `LlmClient` from `core`, used by both apps (FL-026, moved in FL-141) |

### `@kronomind/transport-json`

| Group | Exports |
|---|---|
| Input | `buildFactInputShape`, `readFactInput` and `FactInput`, a fact's input checked against the domain; `readOptionalDate` |
| Output | `FactOutputSchema`, `toFactOutput` and `FactOutput`; `RecordedFactOutputSchema`, `toRecordedFactOutput`; `RecallOutputSchema`, `toRecallOutput`; `FactHistoryOutputSchema`, `toFactHistoryOutput`; `ListDueOutputSchema`, `toListDueOutput` (FL-159); `RememberOutputSchema`, `toRememberOutput` and `REMEMBER_TEXT_LIMIT`, what remembering a text answers in the MCP tool and the documents route (FL-142); `GiveFeedbackInputShape`, `GiveFeedbackOutputSchema` and `toGiveFeedbackOutput`, feedback in the MCP tool and the feedback route (FL-147) |

### `apps/mcp-server`

An application, not a library. It exports nothing. Its entry point is `src/main.ts`, which reads configuration, builds the store, the LLM client and the embedder, and passes them to the use cases behind each tool.

### `apps/api`

An application, like `apps/mcp-server`. It exports nothing. Its entry point is `src/main.ts`, which reads configuration, builds the store, the embedder, the LLM client, and the conflict judge (FL-142) and feedback responder (FL-147) of `maintenance`, and serves the routes of `src/create-api.ts`, each of which finds the caller by token, then calls one use case ([ADR 0030](adr/0030-a-caller-proves-who-they-are-with-a-hashed-bearer-token.md), FL-107).

## What crosses each boundary

| From | To | What crosses |
|---|---|---|
| Agent | `mcp-server` | Tool input as JSON, checked by a Zod schema |
| `mcp-server` | `graph-rag` | Plain immutable data and the dependencies the use case needs |
| Caller | `api` | A request over HTTP with a bearer token; a body as JSON, checked by a Zod schema |
| `api` | `graph-rag` | Plain immutable data and the dependencies the use case needs |
| `graph-rag` | `core` | Calls to fact operations and to the three interfaces |
| `maintenance` | `core` | Calls to fact operations and to the three interfaces |
| `core` | `storage` | `ChangeSet` values and queries, through `MemoryStore` |
| `storage` | SQLite | SQL. Nothing above `storage` sees a row or a statement |

Everything that crosses is plain data. No class instance, database handle or SDK object crosses a package boundary, except the three interface implementations that the composition root passes down.
