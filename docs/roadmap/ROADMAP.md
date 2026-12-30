# Roadmap

The index of Kronomind's delivery plan: its phases, epics and work items, their dependencies and their status. Details of each work item are in its epic file. How to read and maintain this index is in [`README.md`](README.md); the requirements it traces to are in [`docs/product/REQUIREMENTS.md`](../product/REQUIREMENTS.md).

**Status on 2026-12-30:** the first feature code exists. 159 of 161 work items are `Completed`: FL-001, FL-002, FL-003, FL-004, FL-005, FL-006, FL-007, FL-008, FL-009, FL-010, FL-011, FL-012, FL-013, FL-014, FL-015, FL-016, FL-017, FL-018, FL-019, FL-020, FL-021, FL-022, FL-023, FL-024, FL-025, FL-026, FL-027, FL-028, FL-029, FL-030, FL-031, FL-032, FL-033, FL-034, FL-035, FL-036, FL-037, FL-038, FL-039, FL-040, FL-041, FL-042, FL-043, FL-044, FL-045, FL-046, FL-047, FL-048, FL-049, FL-050, FL-051, FL-052, FL-053, FL-054, FL-055, FL-056, FL-057, FL-058, FL-059, FL-060, FL-061, FL-062, FL-063, FL-064, FL-065, FL-066, FL-067, FL-068, FL-069, FL-070, FL-071, FL-072, FL-073, FL-074, FL-075, FL-076, FL-077, FL-078, FL-079, FL-080, FL-081, FL-082, FL-083, FL-084, FL-085, FL-086, FL-087, FL-088, FL-089, FL-090, FL-091, FL-092, FL-093, FL-094, FL-095, FL-096, FL-097, FL-098, FL-099, FL-100, FL-101, FL-102, FL-103, FL-104, FL-105, FL-106, FL-107, FL-108, FL-109, FL-110, FL-111, FL-112, FL-113, FL-114, FL-115, FL-116, FL-117, FL-118, FL-119, FL-120, FL-121, FL-122, FL-123, FL-124, FL-125, FL-126, FL-127, FL-128, FL-129, FL-130, FL-131, FL-132, FL-133, FL-134, FL-135, FL-136, FL-137, FL-138, FL-139, FL-140, FL-141, FL-142, FL-143, FL-144, FL-145, FL-146, FL-147, FL-148, FL-149, FL-150, FL-151, FL-153, FL-154, FL-155, FL-156, FL-157, FL-158, FL-159, FL-160. The rest are `Pending`. There are no dates in this plan.

## Delivery phases

A phase is a capability that can be demonstrated on a real system, not a list of tasks. A work item may start as soon as its own prerequisites are complete, whichever phase it is in.

| Phase | Capability | Shown to be complete when | Work items |
|---|---|---|---|
| 0. Foundations and design proof | The workspace checks itself, the core model exists as types, and the "fact changed over time" scenarios exist as reviewed data. | `pnpm check` passes in continuous integration on Linux and macOS arm64 (FL-002). A forbidden import fails the check (FL-001). The storage contract suite passes against the in-memory store (FL-012, FL-067). The eleven timeline scenarios validate against their schema (FL-027). | 11 |
| 1. Product 1 for code | Claude Code and Codex save and recall project memory through the MCP server, from one SQLite file, with as-of and known-at questions answered correctly. | The smoke test records a fact, restarts the server and recalls it (FL-037). The storage contract suite passes against SQLite (FL-014 to FL-017, FL-068). Every extraction case passes in replay: each required fact is extracted and no forbidden one is (FL-069). The owner has registered the server with both hosts on an Apple Silicon Mac (FL-038). The performance targets in REQ-35 are met within their stated tolerance (FL-066). | 45 |
| 2. Self-correction | New information that conflicts with a stored fact is resolved, or proposed for approval, at write time. Feedback is recorded and acted on. Content can be purged. | On the timeline scenarios in replay, the staleness rate and the false invalidation rate are 0 (FL-042). After a purge, the content cannot be read through any read method or query of the database (FL-061). Under the human-approval policy a change waits as a proposal until a person approves it with a command (FL-070). | 14 |
| 3. Self-healing | A maintenance run verifies code facts against the repository without an LLM, merges duplicate entities, repairs anchors and archives unused facts. | On fixture repositories, with an LLM client that fails if called, a changed manifest version supersedes the stored fact (FL-062), and a deleted file or a missing function name flags it (FL-050, FL-071). A merge can be undone (FL-063). An archived fact is left out of recall and can be restored (FL-065, FL-073). | 17 |
| 4. Generic core, Postgres and HTTP API | See [EPIC-10](epics/EPIC-10.md) | Defined when the phase is near | 26 |
| 5. Approvals, organisations and documents | See [EPIC-11](epics/EPIC-11.md) | Defined when the phase is near | 11 |
| 6. Domain adapters | See [EPIC-12](epics/EPIC-12.md) | Defined when the phase is near | 37 |

## Epics

| Epic | Name | Phases | Work items | Status |
|---|---|---|---|---|
| [EPIC-01](epics/EPIC-01.md) | Workspace and tooling | 0-1, 3 | 4 | Completed |
| [EPIC-02](epics/EPIC-02.md) | Core model and fact operations | 0-1 | 9 | Completed |
| [EPIC-03](epics/EPIC-03.md) | SQLite storage | 0-1 | 10 | Completed |
| [EPIC-04](epics/EPIC-04.md) | Remember | 0-1 | 10 | Completed |
| [EPIC-05](epics/EPIC-05.md) | Recall | 1 | 6 | Completed |
| [EPIC-06](epics/EPIC-06.md) | MCP server | 1, 3 | 11 | Completed |
| [EPIC-07](epics/EPIC-07.md) | Evaluation | 0-2 | 10 | Completed |
| [EPIC-08](epics/EPIC-08.md) | Self-correction | 2 | 13 | Completed |
| [EPIC-09](epics/EPIC-09.md) | Self-healing | 3 | 14 | Completed |
| [EPIC-10](epics/EPIC-10.md) | Generic core and Postgres | 4 | 9 | Completed |
| [EPIC-11](epics/EPIC-11.md) | Approvals and organisations | 5 | 6 | Completed |
| [EPIC-12](epics/EPIC-12.md) | Domain adapters | 6 | In an epic per adapter | Pending |
| [EPIC-13](epics/EPIC-13.md) | Healthcare proof on invented data | 6 | 8 | Completed |
| [EPIC-14](epics/EPIC-14.md) | Clinical facts on invented data | 6 | 5 | Completed |
| [EPIC-15](epics/EPIC-15.md) | Callers, access control and read auditing | 4 | 10 | Completed |
| [EPIC-16](epics/EPIC-16.md) | Patient rights and patient identity on invented data | 6 | 8 | Completed |
| [EPIC-17](epics/EPIC-17.md) | The caller of a change | 4 | 3 | Completed |
| [EPIC-18](epics/EPIC-18.md) | Postgres recall within budget | 4 | 4 | Completed |
| [EPIC-19](epics/EPIC-19.md) | Patient documents | 5 | 5 | Completed |
| [EPIC-20](epics/EPIC-20.md) | Customer support on invented data | 6 | 7 | Pending |
| [EPIC-21](epics/EPIC-21.md) | Personal business memory on invented data | 6 | 9 | Pending |

## Work items

### Phase 0: Foundations and design proof

| ID | Title | Epic | Depends on | Status |
|---|---|---|---|---|
| [FL-001](epics/EPIC-01.md#fl-001-scaffold-the-pnpm-workspace-with-one-check-command) | Scaffold the pnpm workspace with one check command | EPIC-01 | None | Completed |
| [FL-002](epics/EPIC-01.md#fl-002-run-the-check-in-continuous-integration-on-linux-and-macos-arm64) | Run the check in continuous integration on Linux and macOS arm64 | EPIC-01 | FL-001 | Completed |
| [FL-004](epics/EPIC-02.md#fl-004-result-type-and-the-shared-error-codes) | Result type and the shared error codes | EPIC-02 | FL-001 | Completed |
| [FL-005](epics/EPIC-02.md#fl-005-timestamps-and-date-input) | Timestamps and date input | EPIC-02 | FL-004 | Completed |
| [FL-006](epics/EPIC-02.md#fl-006-schemas-and-types-for-entities-facts-sources-audit-entries-change-sets-and-domains) | Schemas and types for entities, facts, sources, audit entries, change sets and domains | EPIC-02 | FL-005 | Completed |
| [FL-007](epics/EPIC-02.md#fl-007-memorystore-interface-and-the-in-memory-store-commit-and-structural-reads) | MemoryStore interface and the in-memory store: commit and structural reads | EPIC-02 | FL-006 | Completed |
| [FL-012](epics/EPIC-03.md#fl-012-storage-contract-suite-fixture-time-reads-commit-and-refusals) | Storage contract suite: fixture, time, reads, commit and refusals | EPIC-03 | FL-007 | Completed |
| [FL-018](epics/EPIC-04.md#fl-018-software-development-domain-entity-types-and-predicates) | Software development domain: entity types and predicates | EPIC-04 | FL-006 | Completed |
| [FL-027](epics/EPIC-07.md#fl-027-timeline-scenarios-as-reviewed-data) | Timeline scenarios as reviewed data | EPIC-07 | FL-006, FL-018 | Completed |
| [FL-056](epics/EPIC-02.md#fl-056-in-memory-search-lanes-and-test-helpers) | In-memory search lanes and test helpers | EPIC-02 | FL-007 | Completed |
| [FL-067](epics/EPIC-03.md#fl-067-storage-contract-suite-single-value-rule-namespaces-and-search-lanes) | Storage contract suite: single-value rule, namespaces and search lanes | EPIC-03 | FL-012, FL-056 | Completed |

### Phase 1: Product 1 for code

| ID | Title | Epic | Depends on | Status |
|---|---|---|---|---|
| [FL-003](epics/EPIC-01.md#fl-003-install-the-packed-server-on-a-clean-machine-in-ci) | Install the packed server on a clean machine in CI | EPIC-01 | FL-002, FL-037 | Completed |
| [FL-008](epics/EPIC-02.md#fl-008-recordfacts-operation-including-restatement) | recordFacts operation, including restatement | EPIC-02 | FL-007, FL-056 | Completed |
| [FL-009](epics/EPIC-02.md#fl-009-invalidatefact-operation-retraction-and-correction) | invalidateFact operation: retraction and correction | EPIC-02 | FL-008, FL-056 | Completed |
| [FL-010](epics/EPIC-02.md#fl-010-endfact-operation-ending-a-fact-and-succession) | endFact operation: ending a fact and succession | EPIC-02 | FL-008, FL-056 | Completed |
| [FL-011](epics/EPIC-02.md#fl-011-findconflictcandidates-operation) | findConflictCandidates operation | EPIC-02 | FL-007, FL-056 | Completed |
| [FL-013](epics/EPIC-03.md#fl-013-migration-runner-and-the-first-migration) | Migration runner and the first migration | EPIC-03 | FL-001, FL-004, FL-005 | Completed |
| [FL-014](epics/EPIC-03.md#fl-014-sqlite-store-opening-connection-settings-and-commit) | SQLite store: opening, connection settings and commit | EPIC-03 | FL-002, FL-012, FL-013 | Completed |
| [FL-015](epics/EPIC-03.md#fl-015-sqlite-structural-reads-with-the-time-predicate) | SQLite structural reads with the time predicate | EPIC-03 | FL-014, FL-068 | Completed |
| [FL-016](epics/EPIC-03.md#fl-016-keyword-lane-on-fts5) | Keyword lane on FTS5 | EPIC-03 | FL-015 | Completed |
| [FL-017](epics/EPIC-03.md#fl-017-vector-lane-on-a-plain-table-with-model-checking) | Vector lane on a plain table, with model checking | EPIC-03 | FL-002, FL-015 | Completed |
| [FL-019](epics/EPIC-04.md#fl-019-anthropic-llm-client) | Anthropic LLM client | EPIC-04 | FL-006 | Completed |
| [FL-020](epics/EPIC-04.md#fl-020-entity-resolution-by-exact-name) | Entity resolution by exact name | EPIC-04 | FL-007, FL-056 | Completed |
| [FL-021](epics/EPIC-04.md#fl-021-extraction-of-facts-from-text) | Extraction of facts from text | EPIC-04 | FL-018, FL-029, FL-056 | Completed |
| [FL-022](epics/EPIC-04.md#fl-022-secret-check-that-refuses-a-write) | Secret check that refuses a write | EPIC-04 | FL-004 | Completed |
| [FL-023](epics/EPIC-04.md#fl-023-remember-use-case-tested-with-a-scripted-llm) | remember use case, tested with a scripted LLM | EPIC-04 | FL-008, FL-011, FL-020, FL-021, FL-022, FL-056 | Completed |
| [FL-024](epics/EPIC-04.md#fl-024-recordstructuredfacts-use-case) | recordStructuredFacts use case | EPIC-04 | FL-008, FL-011, FL-020, FL-022, FL-023, FL-056 | Completed |
| [FL-025](epics/EPIC-04.md#fl-025-changefact-use-case) | changeFact use case | EPIC-04 | FL-009, FL-010, FL-020, FL-022, FL-056 | Completed |
| [FL-026](epics/EPIC-05.md#fl-026-local-embedder-with-bge-small-en-v15) | Local embedder with bge-small-en-v1.5 | EPIC-05 | FL-002, FL-006 | Completed |
| [FL-028](epics/EPIC-07.md#fl-028-record-and-replay-wrapper-for-the-llm-client) | Record-and-replay wrapper for the LLM client | EPIC-07 | FL-006, FL-027 | Completed |
| [FL-029](epics/EPIC-07.md#fl-029-extraction-cases) | Extraction cases | EPIC-07 | FL-018, FL-027 | Completed |
| [FL-030](epics/EPIC-05.md#fl-030-rank-fusion-as-a-pure-function) | Rank fusion as a pure function | EPIC-05 | FL-004 | Completed |
| [FL-031](epics/EPIC-05.md#fl-031-recall-use-case) | recall use case | EPIC-05 | FL-007, FL-030, FL-056 | Completed |
| [FL-032](epics/EPIC-05.md#fl-032-getfacthistory-use-case) | getFactHistory use case | EPIC-05 | FL-007, FL-056 | Completed |
| [FL-033](epics/EPIC-05.md#fl-033-retrieval-eval-harness-and-data) | Retrieval eval: harness and data | EPIC-05 | FL-008, FL-016, FL-017, FL-026, FL-031 | Completed |
| [FL-034](epics/EPIC-06.md#fl-034-server-configuration-and-composition-root) | Server configuration and composition root | EPIC-06 | FL-014, FL-015, FL-016, FL-017, FL-026 | Completed |
| [FL-035](epics/EPIC-06.md#fl-035-remember-and-recordfact-tools) | remember and record_fact tools | EPIC-06 | FL-019, FL-058, FL-023, FL-024 | Completed |
| [FL-036](epics/EPIC-06.md#fl-036-invalidatefact-and-getfacthistory-tools) | invalidate_fact and get_fact_history tools | EPIC-06 | FL-018, FL-035, FL-058, FL-025, FL-032 | Completed |
| [FL-037](epics/EPIC-06.md#fl-037-smoke-test-over-stdio-with-a-restart) | Smoke test over stdio with a restart | EPIC-06 | FL-002, FL-035, FL-036 | Completed |
| [FL-038](epics/EPIC-06.md#fl-038-registration-guide-for-claude-code-and-codex-confirmed-on-apple-silicon) | Registration guide for Claude Code and Codex, confirmed on Apple Silicon | EPIC-06 | FL-037 | Completed |
| [FL-057](epics/EPIC-05.md#fl-057-lane-weights-chosen-by-measurement) | Lane weights chosen by measurement | EPIC-05 | FL-033 | Completed |
| [FL-058](epics/EPIC-06.md#fl-058-recall-tool-end-to-end) | recall tool end to end | EPIC-06 | FL-008, FL-034, FL-031 | Completed |
| [FL-066](epics/EPIC-07.md#fl-066-performance-benchmark-and-budgets) | Performance benchmark and budgets | EPIC-07 | FL-002, FL-058, FL-035 | Completed |
| [FL-068](epics/EPIC-03.md#fl-068-sqlite-single-value-rule-error-mapping-and-two-writers-on-one-file) | SQLite single-value rule, error mapping and two writers on one file | EPIC-03 | FL-014, FL-067 | Completed |
| [FL-069](epics/EPIC-04.md#fl-069-extraction-replay-run-and-recordings) | Extraction replay run and recordings | EPIC-04 | FL-023, FL-029, FL-028, FL-019 | Completed |
| [FL-074](epics/EPIC-07.md#fl-074-token-and-tool-call-comparison-with-and-without-factloom) | Token and tool-call comparison with and without Factloom | EPIC-07 | FL-038 | Completed |
| [FL-075](epics/EPIC-07.md#fl-075-property-based-tests-of-the-time-rules) | Property-based tests of the time rules | EPIC-07 | FL-056, FL-067 | Completed |
| [FL-076](epics/EPIC-07.md#fl-076-differential-tests-between-the-in-memory-store-and-sqlite) | Differential tests between the in-memory store and SQLite | EPIC-07 | FL-075, FL-068, FL-016, FL-017 | Completed |
| [FL-077](epics/EPIC-07.md#fl-077-mutation-testing-trial-on-core) | Mutation-testing trial on core | EPIC-07 | FL-008, FL-009, FL-010, FL-011 | Completed |
| [FL-078](epics/EPIC-04.md#fl-078-remember-reads-we-as-the-configured-repository) | remember reads "we" as the configured repository | EPIC-04 | FL-069, FL-034 | Completed |
| [FL-079](epics/EPIC-06.md#fl-079-a-registered-coding-agent-uses-factloom-rather-than-only-its-built-in-memory) | A registered coding agent uses Factloom rather than only its built-in memory | EPIC-06 | FL-074, FL-038 | Completed |
| [FL-080](epics/EPIC-06.md#fl-080-fewer-turns-for-a-coding-agent-that-uses-factloom) | Fewer turns for a coding agent that uses Factloom | EPIC-06 | FL-079 | Completed |
| [FL-081](epics/EPIC-07.md#fl-081-token-comparison-on-why-did-this-change-tasks) | Token comparison on why-did-this-change tasks | EPIC-07 | FL-074, FL-080 | Completed |
| [FL-083](epics/EPIC-06.md#fl-083-the-recall-hook-says-when-memory-has-nothing-and-the-agent-records-a-reason-it-is-told) | The recall hook says when memory has nothing, and the agent records a reason it is told | EPIC-06 | FL-080, FL-081 | Completed |
| [FL-086](epics/EPIC-03.md#fl-086-two-processes-opening-a-new-database-at-once) | Two processes opening a new database at once | EPIC-03 | FL-013, FL-014, FL-068 | Completed |
| [FL-087](epics/EPIC-03.md#fl-087-the-lock-error-on-first-open-on-macos) | The lock error on first open on macOS | EPIC-03 | FL-086 | Completed |

### Phase 2: Self-correction

| ID | Title | Epic | Depends on | Status |
|---|---|---|---|---|
| [FL-039](epics/EPIC-07.md#fl-039-scenario-runner) | Scenario runner | EPIC-07 | FL-027, FL-028, FL-069, FL-025, FL-032, FL-015 | Completed |
| [FL-040](epics/EPIC-08.md#fl-040-create-the-maintenance-package-and-its-boundary-rules) | Create the maintenance package and its boundary rules | EPIC-08 | FL-001 | Completed |
| [FL-041](epics/EPIC-08.md#fl-041-conflict-judge) | Conflict judge | EPIC-08 | FL-040, FL-011, FL-019, FL-027, FL-028 | Completed |
| [FL-042](epics/EPIC-08.md#fl-042-automatic-correction-inside-remember) | Automatic correction inside remember | EPIC-08 | FL-035, FL-041, FL-039 | Completed |
| [FL-043](epics/EPIC-08.md#fl-043-proposed-changes-storage-and-operations) | Proposed changes: storage and operations | EPIC-08 | FL-042 | Completed |
| [FL-044](epics/EPIC-08.md#fl-044-revisevalidtime-operation) | reviseValidTime operation | EPIC-08 | FL-010 | Completed |
| [FL-045](epics/EPIC-08.md#fl-045-confidence-history-and-adjustconfidence) | Confidence history and adjustConfidence | EPIC-08 | FL-015, FL-016, FL-017 | Completed |
| [FL-046](epics/EPIC-08.md#fl-046-feedback-operation-and-migration) | Feedback operation and migration | EPIC-08 | FL-015, FL-022 | Completed |
| [FL-047](epics/EPIC-08.md#fl-047-purge-design-proven-by-a-spike) | Purge design, proven by a spike | EPIC-08 | FL-015 | Completed |
| [FL-059](epics/EPIC-08.md#fl-059-givefeedback-tool) | give_feedback tool | EPIC-08 | FL-046, FL-036, FL-058 | Completed |
| [FL-060](epics/EPIC-08.md#fl-060-acting-on-feedback) | Acting on feedback | EPIC-08 | FL-046, FL-045, FL-042 | Completed |
| [FL-061](epics/EPIC-08.md#fl-061-purge-operation) | Purge operation | EPIC-08 | FL-047, FL-016, FL-017 | Completed |
| [FL-070](epics/EPIC-08.md#fl-070-human-approval-policy-in-remember-with-a-command-to-list-approve-and-reject) | Human-approval policy in remember, with a command to list, approve and reject | EPIC-08 | FL-043, FL-042, FL-034 | Completed |
| [FL-072](epics/EPIC-08.md#fl-072-purge-command) | Purge command | EPIC-08 | FL-061, FL-034 | Completed |

### Phase 3: Self-healing

| ID | Title | Epic | Depends on | Status |
|---|---|---|---|---|
| [FL-048](epics/EPIC-09.md#fl-048-maintenance-run-entry-point) | Maintenance run entry point | EPIC-09 | FL-040, FL-034, FL-037 | Completed |
| [FL-049](epics/EPIC-09.md#fl-049-verification-records-and-the-stale-and-orphaned-lists) | Verification records and the stale and orphaned lists | EPIC-09 | FL-015, FL-045, FL-061 | Completed |
| [FL-050](epics/EPIC-09.md#fl-050-deterministic-verification-repository-reader-and-path-checks) | Deterministic verification: repository reader and path checks | EPIC-09 | FL-018, FL-048, FL-049 | Completed |
| [FL-051](epics/EPIC-09.md#fl-051-llm-verification-as-the-last-rung) | LLM verification as the last rung | EPIC-09 | FL-062, FL-028, FL-022 | Completed |
| [FL-052](epics/EPIC-09.md#fl-052-entity-merge-with-read-resolution) | Entity merge with read resolution | EPIC-09 | FL-015, FL-016, FL-017 | Completed |
| [FL-053](epics/EPIC-09.md#fl-053-duplicate-entity-detection-by-name) | Duplicate entity detection by name | EPIC-09 | FL-048, FL-052, FL-063 | Completed |
| [FL-054](epics/EPIC-09.md#fl-054-anchor-repair-for-moved-and-renamed-files) | Anchor repair for moved and renamed files | EPIC-09 | FL-050 | Completed |
| [FL-055](epics/EPIC-09.md#fl-055-usage-tracking) | Usage tracking | EPIC-09 | FL-015, FL-031, FL-058 | Completed |
| [FL-062](epics/EPIC-09.md#fl-062-deterministic-verification-manifest-version-check-and-succession) | Deterministic verification: manifest version check and succession | EPIC-09 | FL-050, FL-018 | Completed |
| [FL-063](epics/EPIC-09.md#fl-063-undo-a-merge-and-refuse-a-conflicting-merge) | Undo a merge and refuse a conflicting merge | EPIC-09 | FL-052 | Completed |
| [FL-064](epics/EPIC-09.md#fl-064-duplicate-entity-detection-by-similarity) | Duplicate entity detection by similarity | EPIC-09 | FL-053, FL-028 | Completed |
| [FL-065](epics/EPIC-09.md#fl-065-archive-and-unarchive-operations) | Archive and unarchive operations | EPIC-09 | FL-055, FL-058 | Completed |
| [FL-071](epics/EPIC-09.md#fl-071-deterministic-verification-function-check-by-text-search) | Deterministic verification: function check by text search | EPIC-09 | FL-050, FL-018 | Completed |
| [FL-073](epics/EPIC-09.md#fl-073-archived-facts-left-out-of-recall-and-the-archiving-job) | Archived facts left out of recall, and the archiving job | EPIC-09 | FL-065, FL-048, FL-058 | Completed |
| [FL-082](epics/EPIC-06.md#fl-082-a-self-healing-codebase-map-for-coding-agents) | A self-healing codebase map for coding agents | EPIC-06 | FL-080, FL-081, FL-050, FL-054 | Completed |
| [FL-084](epics/EPIC-06.md#fl-084-the-code-base-map-recorded-without-the-agent) | The code base map recorded without the agent | EPIC-06 | FL-082, FL-083 | Completed |
| [FL-085](epics/EPIC-01.md#fl-085-rename-the-project-to-kronomind) | Rename the project to Kronomind | EPIC-01 | FL-084 | Completed |

### Phase 4: Generic core, Postgres and HTTP API

| ID | Title | Epic | Depends on | Status |
|---|---|---|---|---|
| [FL-101](epics/EPIC-15.md#fl-101-adr-the-safeguards-come-before-postgres) | ADR: the safeguards come before Postgres | EPIC-15 | None | Completed |
| [FL-102](epics/EPIC-15.md#fl-102-http-layer-and-caller-identity-read-in-primary-sources) | HTTP layer and caller identity read in primary sources | EPIC-15 | None | Completed |
| [FL-103](epics/EPIC-15.md#fl-103-adr-how-a-caller-is-identified-and-the-http-layer) | ADR: how a caller is identified, and the HTTP layer | EPIC-15 | FL-102, FL-101 | Completed |
| [FL-104](epics/EPIC-15.md#fl-104-adr-access-labels-on-sources-inherited-by-facts) | ADR: access labels on sources, inherited by facts | EPIC-15 | FL-101 | Completed |
| [FL-105](epics/EPIC-15.md#fl-105-adr-a-log-of-reads-separate-from-the-audit-log) | ADR: a log of reads, separate from the audit log | EPIC-15 | FL-101 | Completed |
| [FL-106](epics/EPIC-15.md#fl-106-callers-in-the-store) | Callers in the store | EPIC-15 | FL-103 | Completed |
| [FL-107](epics/EPIC-15.md#fl-107-the-http-api-with-caller-identity) | The HTTP API with caller identity | EPIC-15 | FL-106, FL-102 | Completed |
| [FL-108](epics/EPIC-15.md#fl-108-per-fact-access-control-in-the-read-path) | Per-fact access control in the read path | EPIC-15 | FL-104, FL-107 | Completed |
| [FL-109](epics/EPIC-15.md#fl-109-read-access-auditing) | Read-access auditing | EPIC-15 | FL-105, FL-107 | Completed |
| [FL-110](epics/EPIC-15.md#fl-110-two-invented-clinicians-through-the-api) | Two invented clinicians through the API | EPIC-15 | FL-108, FL-109 | Completed |
| [FL-119](epics/EPIC-17.md#fl-119-adr-a-change-names-the-caller-it-was-made-for) | ADR: a change names the caller it was made for | EPIC-17 | None | Completed |
| [FL-120](epics/EPIC-17.md#fl-120-the-caller-of-a-change-set-in-both-stores) | The caller of a change set in both stores | EPIC-17 | FL-119 | Completed |
| [FL-121](epics/EPIC-17.md#fl-121-every-operation-names-its-caller-and-fact-history-shows-it) | Every operation names its caller, and fact history shows it | EPIC-17 | FL-120 | Completed |
| [FL-122](epics/EPIC-10.md#fl-122-postgresql-18-pgvector-and-node-postgres-read-in-primary-sources-and-a-spike) | PostgreSQL 18, pgvector and node-postgres read in primary sources and a spike | EPIC-10 | None | Completed |
| [FL-123](epics/EPIC-10.md#fl-123-adrs-the-postgres-store-and-its-lock-on-a-namespace) | ADRs: the Postgres store, and its lock on a namespace | EPIC-10 | FL-122 | Completed |
| [FL-124](epics/EPIC-10.md#fl-124-the-software-development-domain-as-a-domain-adapter) | The software development domain as a domain adapter | EPIC-10 | None | Completed |
| [FL-125](epics/EPIC-10.md#fl-125-the-postgres-stores-connection-schema-and-migrations) | The Postgres store's connection, schema and migrations | EPIC-10 | FL-123 | Completed |
| [FL-126](epics/EPIC-10.md#fl-126-the-postgres-commit) | The Postgres commit | EPIC-10 | FL-125 | Completed |
| [FL-127](epics/EPIC-10.md#fl-127-the-postgres-reads) | The Postgres reads | EPIC-10 | FL-126 | Completed |
| [FL-128](epics/EPIC-10.md#fl-128-the-postgres-lanes-and-the-whole-contract-suite-on-postgres) | The Postgres lanes, and the whole contract suite on Postgres | EPIC-10 | FL-127 | Completed |
| [FL-129](epics/EPIC-10.md#fl-129-the-http-api-on-postgres) | The HTTP API on Postgres | EPIC-10 | FL-128 | Completed |
| [FL-130](epics/EPIC-10.md#fl-130-the-scenarios-the-retrieval-eval-and-the-benchmark-on-postgres) | The scenarios, the retrieval eval and the benchmark on Postgres | EPIC-10 | FL-128 | Completed |
| [FL-131](epics/EPIC-18.md#fl-131-spike-exact-speedups-of-the-vector-lane-and-an-approximate-index-if-needed) | Spike: exact speedups of the vector lane, and an approximate index if needed | EPIC-18 | None | Completed |
| [FL-132](epics/EPIC-18.md#fl-132-adr-how-the-postgres-vector-lane-meets-the-budget) | ADR: how the Postgres vector lane meets the budget | EPIC-18 | FL-131 | Completed |
| [FL-133](epics/EPIC-18.md#fl-133-the-postgres-vector-lane-as-decided) | The Postgres vector lane as decided | EPIC-18 | FL-132 | Completed |
| [FL-134](epics/EPIC-18.md#fl-134-the-benchmark-the-eval-and-the-scenarios-on-postgres-again) | The benchmark, the eval and the scenarios on Postgres again | EPIC-18 | FL-133 | Completed |

### Phase 5: Approvals, organisations and documents

| ID | Title | Epic | Depends on | Status |
|---|---|---|---|---|
| [FL-135](epics/EPIC-11.md#fl-135-an-approver-caller-in-both-stores) | An approver caller in both stores | EPIC-11 | None | Completed |
| [FL-136](epics/EPIC-11.md#fl-136-only-an-approver-decides-and-never-its-own-proposal) | Only an approver decides, and never its own proposal | EPIC-11 | FL-135 | Completed |
| [FL-137](epics/EPIC-11.md#fl-137-routes-that-list-merge-proposals-and-decide-proposals) | Routes that list merge proposals and decide proposals | EPIC-11 | FL-136 | Completed |
| [FL-138](epics/EPIC-11.md#fl-138-a-rejected-merge-is-never-merged-by-the-duplicate-job) | A rejected merge is never merged by the duplicate job | EPIC-11 | None | Completed |
| [FL-139](epics/EPIC-11.md#fl-139-two-invented-organisations-and-a-second-clinicians-approval-through-the-api) | Two invented organisations and a second clinician's approval through the API | EPIC-11 | FL-137, FL-138 | Completed |
| [FL-140](epics/EPIC-11.md#fl-140-a-facts-history-shows-the-proposals-over-it) | A fact's history shows the proposals over it | EPIC-11 | FL-136 | Completed |
| [FL-141](epics/EPIC-19.md#fl-141-the-anthropic-llm-client-in-a-package-both-apps-import) | The Anthropic LLM client in a package both apps import | EPIC-19 | None | Completed |
| [FL-142](epics/EPIC-19.md#fl-142-a-route-that-remembers-a-document-version) | A route that remembers a document version | EPIC-19 | FL-141 | Completed |
| [FL-143](epics/EPIC-19.md#fl-143-an-invented-discharge-letter-amended-through-the-api) | An invented discharge letter amended through the API | EPIC-19 | FL-142 | Completed |
| [FL-144](epics/EPIC-19.md#fl-144-a-python-worker-that-reads-pdf-files-and-scans) | A Python worker that reads PDF files and scans | EPIC-19 | FL-142 | Completed |
| [FL-145](epics/EPIC-19.md#fl-145-the-workers-check-in-ci-and-the-worker-against-the-api) | The worker's check in CI, and the worker against the API | EPIC-19 | FL-143, FL-144 | Completed |

### Phase 6: Domain adapters

| ID | Title | Epic | Depends on | Status |
|---|---|---|---|---|
| [FL-088](epics/EPIC-13.md#fl-088-healthcare-rules-read-in-their-official-texts) | Healthcare rules read in their official texts | EPIC-13 | None | Completed |
| [FL-089](epics/EPIC-13.md#fl-089-adr-the-healthcare-proof-comes-before-phase-4) | ADR: the healthcare proof comes before phase 4 | EPIC-13 | FL-088 | Completed |
| [FL-090](epics/EPIC-13.md#fl-090-human-approval-for-a-reported-change-with-a-replacement) | Human approval for a reported change with a replacement | EPIC-13 | FL-070 | Completed |
| [FL-091](epics/EPIC-13.md#fl-091-healthcare-domain-as-data-and-choosing-the-domain-at-start) | Healthcare domain as data, and choosing the domain at start | EPIC-13 | FL-089 | Completed |
| [FL-092](epics/EPIC-13.md#fl-092-fhir-r4-import-by-fixed-rules) | FHIR R4 import by fixed rules | EPIC-13 | FL-095, FL-091 | Completed |
| [FL-093](epics/EPIC-13.md#fl-093-healthcare-scenarios-on-invented-data) | Healthcare scenarios on invented data | EPIC-13 | FL-092, FL-027 | Completed |
| [FL-094](epics/EPIC-13.md#fl-094-healthcare-demo-command) | Healthcare demo command | EPIC-13 | FL-093 | Completed |
| [FL-095](epics/EPIC-13.md#fl-095-proposals-that-hold-a-retraction-or-an-end-with-nothing-after-it) | Proposals that hold a retraction or an end with nothing after it | EPIC-13 | FL-090 | Completed |
| [FL-096](epics/EPIC-14.md#fl-096-adr-a-negated-clinical-fact-is-a-specific-predicate) | ADR: a negated clinical fact is a specific predicate | EPIC-14 | FL-094 | Completed |
| [FL-097](epics/EPIC-14.md#fl-097-negated-facts-in-the-healthcare-domain-and-the-fhir-import) | Negated facts in the healthcare domain and the FHIR import | EPIC-14 | FL-096 | Completed |
| [FL-098](epics/EPIC-14.md#fl-098-adr-how-a-measured-value-is-a-fact) | ADR: how a measured value is a fact | EPIC-14 | FL-094 | Completed |
| [FL-099](epics/EPIC-14.md#fl-099-a-unit-beside-a-facts-value) | A unit beside a fact's value | EPIC-14 | FL-098 | Completed |
| [FL-100](epics/EPIC-14.md#fl-100-observation-import) | Observation import | EPIC-14 | FL-099, FL-097 | Completed |
| [FL-111](epics/EPIC-16.md#fl-111-the-right-to-amend-and-fhir-r4-read-in-primary-sources) | The right to amend and FHIR R4 read in primary sources | EPIC-16 | None | Completed |
| [FL-112](epics/EPIC-16.md#fl-112-adr-annotations-linked-to-a-fact) | ADR: annotations linked to a fact | EPIC-16 | FL-111 | Completed |
| [FL-113](epics/EPIC-16.md#fl-113-adr-an-entity-merge-waits-for-a-person-under-human-approval) | ADR: an entity merge waits for a person under human approval | EPIC-16 | None | Completed |
| [FL-114](epics/EPIC-16.md#fl-114-recording-a-fact-is-a-read) | Recording a fact is a read | EPIC-16 | None | Completed |
| [FL-115](epics/EPIC-16.md#fl-115-annotations-in-the-store-and-the-read-path) | Annotations in the store and the read path | EPIC-16 | FL-112 | Completed |
| [FL-116](epics/EPIC-16.md#fl-116-annotations-recorded-by-a-person-and-by-a-caller) | Annotations recorded by a person and by a caller | EPIC-16 | FL-115 | Completed |
| [FL-117](epics/EPIC-16.md#fl-117-merge-proposals-under-human-approval) | Merge proposals under human approval | EPIC-16 | FL-113 | Completed |
| [FL-118](epics/EPIC-16.md#fl-118-an-invented-patient-with-a-disputed-fact-and-a-duplicate-record) | An invented patient with a disputed fact and a duplicate record | EPIC-16 | FL-114, FL-116, FL-117 | Completed |
| [FL-146](epics/EPIC-20.md#fl-146-a-correction-policy-per-predicate) | A correction policy per predicate | EPIC-20 | None | Completed |
| [FL-147](epics/EPIC-20.md#fl-147-feedback-over-the-http-api) | Feedback over the HTTP API | EPIC-20 | FL-146 | Completed |
| [FL-148](epics/EPIC-20.md#fl-148-erasure-read-in-the-official-text-and-what-a-purge-leaves-in-postgres) | Erasure read in the official text, and what a purge leaves in Postgres | EPIC-20 | None | Completed |
| [FL-149](epics/EPIC-20.md#fl-149-the-purge-command-on-postgres) | The purge command on Postgres | EPIC-20 | FL-148 | Completed |
| [FL-150](epics/EPIC-20.md#fl-150-the-customer-support-domain) | The customer support domain | EPIC-20 | FL-146 | Completed |
| [FL-151](epics/EPIC-20.md#fl-151-five-invented-support-scenarios-on-both-stores) | Five invented support scenarios on both stores | EPIC-20 | FL-147, FL-149, FL-150 | Completed |
| [FL-152](epics/EPIC-20.md#fl-152-a-real-model-reads-invented-support-texts) | A real model reads invented support texts | EPIC-20 | FL-150 | Pending |
| [FL-153](epics/EPIC-21.md#fl-153-whether-a-name-can-be-purged-and-what-the-gdpr-says-about-personal-notes) | Whether a name can be purged, and what the GDPR says about personal notes | EPIC-21 | None | Completed |
| [FL-154](epics/EPIC-21.md#fl-154-purging-an-entity-in-every-store) | Purging an entity in every store | EPIC-21 | FL-153 | Completed |
| [FL-155](epics/EPIC-21.md#fl-155-the-command-that-purges-an-entity) | The command that purges an entity | EPIC-21 | FL-154 | Completed |
| [FL-156](epics/EPIC-21.md#fl-156-a-value-rule-on-a-predicate) | A value rule on a predicate | EPIC-21 | None | Completed |
| [FL-157](epics/EPIC-21.md#fl-157-the-servers-time-zone) | The server's time zone | EPIC-21 | None | Completed |
| [FL-158](epics/EPIC-21.md#fl-158-the-personal-business-domain) | The personal business domain | EPIC-21 | FL-156 | Completed |
| [FL-159](epics/EPIC-21.md#fl-159-the-due-list-and-the-report-of-what-is-late) | The due list, and the report of what is late | EPIC-21 | FL-157, FL-158 | Completed |
| [FL-160](epics/EPIC-21.md#fl-160-six-invented-stories) | Six invented stories | EPIC-21 | FL-155, FL-158, FL-159 | Completed |
| [FL-161](epics/EPIC-21.md#fl-161-a-real-model-reads-invented-notes) | A real model reads invented notes | EPIC-21 | FL-158 | Pending |

## Dependencies

Arrows point from a prerequisite to the work item that needs it. Only direct prerequisites are drawn. The order of epics and identifiers is not a dependency.

### Phases 0 and 1

```mermaid
flowchart LR
  subgraph EPIC01["EPIC-01 Workspace and tooling"]
    FL001["FL-001"]
    FL002["FL-002"]
    FL003["FL-003"]
  end
  subgraph EPIC02["EPIC-02 Core model and fact operations"]
    FL004["FL-004"]
    FL005["FL-005"]
    FL006["FL-006"]
    FL007["FL-007"]
    FL008["FL-008"]
    FL009["FL-009"]
    FL010["FL-010"]
    FL011["FL-011"]
    FL056["FL-056"]
  end
  subgraph EPIC03["EPIC-03 SQLite storage"]
    FL012["FL-012"]
    FL013["FL-013"]
    FL014["FL-014"]
    FL015["FL-015"]
    FL016["FL-016"]
    FL017["FL-017"]
    FL067["FL-067"]
    FL068["FL-068"]
    FL086["FL-086"]
    FL087["FL-087"]
  end
  subgraph EPIC04["EPIC-04 Remember"]
    FL018["FL-018"]
    FL019["FL-019"]
    FL020["FL-020"]
    FL021["FL-021"]
    FL022["FL-022"]
    FL023["FL-023"]
    FL024["FL-024"]
    FL025["FL-025"]
    FL069["FL-069"]
    FL078["FL-078"]
  end
  subgraph EPIC05["EPIC-05 Recall"]
    FL026["FL-026"]
    FL030["FL-030"]
    FL031["FL-031"]
    FL032["FL-032"]
    FL033["FL-033"]
    FL057["FL-057"]
  end
  subgraph EPIC06["EPIC-06 MCP server"]
    FL034["FL-034"]
    FL035["FL-035"]
    FL036["FL-036"]
    FL037["FL-037"]
    FL038["FL-038"]
    FL058["FL-058"]
    FL079["FL-079"]
    FL080["FL-080"]
    FL083["FL-083"]
  end
  subgraph EPIC07["EPIC-07 Evaluation"]
    FL027["FL-027"]
    FL028["FL-028"]
    FL029["FL-029"]
    FL066["FL-066"]
    FL074["FL-074"]
    FL075["FL-075"]
    FL076["FL-076"]
    FL077["FL-077"]
    FL081["FL-081"]
  end
  FL001 --> FL002
  FL002 --> FL003
  FL037 --> FL003
  FL001 --> FL004
  FL004 --> FL005
  FL005 --> FL006
  FL006 --> FL007
  FL007 --> FL008
  FL056 --> FL008
  FL008 --> FL009
  FL056 --> FL009
  FL008 --> FL010
  FL056 --> FL010
  FL007 --> FL011
  FL056 --> FL011
  FL007 --> FL012
  FL001 --> FL013
  FL004 --> FL013
  FL005 --> FL013
  FL002 --> FL014
  FL012 --> FL014
  FL013 --> FL014
  FL014 --> FL015
  FL068 --> FL015
  FL015 --> FL016
  FL002 --> FL017
  FL015 --> FL017
  FL006 --> FL018
  FL006 --> FL019
  FL007 --> FL020
  FL056 --> FL020
  FL018 --> FL021
  FL029 --> FL021
  FL056 --> FL021
  FL004 --> FL022
  FL008 --> FL023
  FL011 --> FL023
  FL020 --> FL023
  FL021 --> FL023
  FL022 --> FL023
  FL056 --> FL023
  FL008 --> FL024
  FL011 --> FL024
  FL020 --> FL024
  FL022 --> FL024
  FL023 --> FL024
  FL056 --> FL024
  FL009 --> FL025
  FL010 --> FL025
  FL020 --> FL025
  FL022 --> FL025
  FL056 --> FL025
  FL002 --> FL026
  FL006 --> FL026
  FL006 --> FL027
  FL018 --> FL027
  FL006 --> FL028
  FL027 --> FL028
  FL018 --> FL029
  FL027 --> FL029
  FL004 --> FL030
  FL007 --> FL031
  FL030 --> FL031
  FL056 --> FL031
  FL007 --> FL032
  FL056 --> FL032
  FL008 --> FL033
  FL016 --> FL033
  FL017 --> FL033
  FL026 --> FL033
  FL031 --> FL033
  FL014 --> FL034
  FL015 --> FL034
  FL016 --> FL034
  FL017 --> FL034
  FL026 --> FL034
  FL019 --> FL035
  FL058 --> FL035
  FL023 --> FL035
  FL024 --> FL035
  FL018 --> FL036
  FL035 --> FL036
  FL058 --> FL036
  FL025 --> FL036
  FL032 --> FL036
  FL002 --> FL037
  FL035 --> FL037
  FL036 --> FL037
  FL037 --> FL038
  FL007 --> FL056
  FL033 --> FL057
  FL008 --> FL058
  FL034 --> FL058
  FL031 --> FL058
  FL002 --> FL066
  FL058 --> FL066
  FL035 --> FL066
  FL012 --> FL067
  FL056 --> FL067
  FL014 --> FL068
  FL067 --> FL068
  FL023 --> FL069
  FL029 --> FL069
  FL028 --> FL069
  FL019 --> FL069
  FL038 --> FL074
  FL056 --> FL075
  FL067 --> FL075
  FL075 --> FL076
  FL068 --> FL076
  FL016 --> FL076
  FL017 --> FL076
  FL008 --> FL077
  FL009 --> FL077
  FL010 --> FL077
  FL011 --> FL077
  FL069 --> FL078
  FL034 --> FL078
  FL074 --> FL079
  FL038 --> FL079
  FL079 --> FL080
  FL074 --> FL081
  FL080 --> FL081
  FL080 --> FL083
  FL081 --> FL083
  FL013 --> FL086
  FL014 --> FL086
  FL068 --> FL086
  FL086 --> FL087
```

### Phases 2 and 3

```mermaid
flowchart LR
  subgraph EPIC01["EPIC-01 Workspace and tooling"]
    FL085["FL-085"]
  end
  subgraph EPIC06["EPIC-06 MCP server"]
    FL082["FL-082"]
    FL084["FL-084"]
  end
  subgraph EPIC07["EPIC-07 Evaluation"]
    FL039["FL-039"]
  end
  subgraph EPIC08["EPIC-08 Self-correction"]
    FL040["FL-040"]
    FL041["FL-041"]
    FL042["FL-042"]
    FL043["FL-043"]
    FL044["FL-044"]
    FL045["FL-045"]
    FL046["FL-046"]
    FL047["FL-047"]
    FL059["FL-059"]
    FL060["FL-060"]
    FL061["FL-061"]
    FL070["FL-070"]
    FL072["FL-072"]
  end
  subgraph EPIC09["EPIC-09 Self-healing"]
    FL048["FL-048"]
    FL049["FL-049"]
    FL050["FL-050"]
    FL051["FL-051"]
    FL052["FL-052"]
    FL053["FL-053"]
    FL054["FL-054"]
    FL055["FL-055"]
    FL062["FL-062"]
    FL063["FL-063"]
    FL064["FL-064"]
    FL065["FL-065"]
    FL071["FL-071"]
    FL073["FL-073"]
  end
  subgraph EARLIER["Earlier phases"]
    FL001["FL-001"]
    FL010["FL-010"]
    FL011["FL-011"]
    FL015["FL-015"]
    FL016["FL-016"]
    FL017["FL-017"]
    FL018["FL-018"]
    FL019["FL-019"]
    FL022["FL-022"]
    FL025["FL-025"]
    FL027["FL-027"]
    FL028["FL-028"]
    FL031["FL-031"]
    FL032["FL-032"]
    FL034["FL-034"]
    FL035["FL-035"]
    FL036["FL-036"]
    FL037["FL-037"]
    FL058["FL-058"]
    FL069["FL-069"]
    FL080["FL-080"]
    FL081["FL-081"]
    FL083["FL-083"]
  end
  FL027 --> FL039
  FL028 --> FL039
  FL069 --> FL039
  FL025 --> FL039
  FL032 --> FL039
  FL015 --> FL039
  FL001 --> FL040
  FL040 --> FL041
  FL011 --> FL041
  FL019 --> FL041
  FL027 --> FL041
  FL028 --> FL041
  FL035 --> FL042
  FL041 --> FL042
  FL039 --> FL042
  FL042 --> FL043
  FL010 --> FL044
  FL015 --> FL045
  FL016 --> FL045
  FL017 --> FL045
  FL015 --> FL046
  FL022 --> FL046
  FL015 --> FL047
  FL040 --> FL048
  FL034 --> FL048
  FL037 --> FL048
  FL015 --> FL049
  FL045 --> FL049
  FL061 --> FL049
  FL018 --> FL050
  FL048 --> FL050
  FL049 --> FL050
  FL062 --> FL051
  FL028 --> FL051
  FL022 --> FL051
  FL015 --> FL052
  FL016 --> FL052
  FL017 --> FL052
  FL048 --> FL053
  FL052 --> FL053
  FL063 --> FL053
  FL050 --> FL054
  FL015 --> FL055
  FL031 --> FL055
  FL058 --> FL055
  FL046 --> FL059
  FL036 --> FL059
  FL058 --> FL059
  FL046 --> FL060
  FL045 --> FL060
  FL042 --> FL060
  FL047 --> FL061
  FL016 --> FL061
  FL017 --> FL061
  FL050 --> FL062
  FL018 --> FL062
  FL052 --> FL063
  FL053 --> FL064
  FL028 --> FL064
  FL055 --> FL065
  FL058 --> FL065
  FL043 --> FL070
  FL042 --> FL070
  FL034 --> FL070
  FL050 --> FL071
  FL018 --> FL071
  FL061 --> FL072
  FL034 --> FL072
  FL065 --> FL073
  FL048 --> FL073
  FL058 --> FL073
  FL080 --> FL082
  FL081 --> FL082
  FL050 --> FL082
  FL054 --> FL082
  FL082 --> FL084
  FL083 --> FL084
  FL084 --> FL085
```

### Phase 4

```mermaid
flowchart LR
  subgraph EPIC10["EPIC-10 Generic core and Postgres"]
    FL122["FL-122"]
    FL123["FL-123"]
    FL124["FL-124"]
    FL125["FL-125"]
    FL126["FL-126"]
    FL127["FL-127"]
    FL128["FL-128"]
    FL129["FL-129"]
    FL130["FL-130"]
  end
  subgraph EPIC15["EPIC-15 Callers, access control and read auditing"]
    FL101["FL-101"]
    FL102["FL-102"]
    FL103["FL-103"]
    FL104["FL-104"]
    FL105["FL-105"]
    FL106["FL-106"]
    FL107["FL-107"]
    FL108["FL-108"]
    FL109["FL-109"]
    FL110["FL-110"]
  end
  subgraph EPIC17["EPIC-17 The caller of a change"]
    FL119["FL-119"]
    FL120["FL-120"]
    FL121["FL-121"]
  end
  subgraph EPIC18["EPIC-18 Postgres recall within budget"]
    FL131["FL-131"]
    FL132["FL-132"]
    FL133["FL-133"]
    FL134["FL-134"]
  end
  FL102 --> FL103
  FL101 --> FL103
  FL101 --> FL104
  FL101 --> FL105
  FL103 --> FL106
  FL106 --> FL107
  FL102 --> FL107
  FL104 --> FL108
  FL107 --> FL108
  FL105 --> FL109
  FL107 --> FL109
  FL108 --> FL110
  FL109 --> FL110
  FL119 --> FL120
  FL120 --> FL121
  FL122 --> FL123
  FL123 --> FL125
  FL125 --> FL126
  FL126 --> FL127
  FL127 --> FL128
  FL128 --> FL129
  FL128 --> FL130
  FL131 --> FL132
  FL132 --> FL133
  FL133 --> FL134
```

### Phase 5

```mermaid
flowchart LR
  subgraph EPIC11["EPIC-11 Approvals and organisations"]
    FL135["FL-135"]
    FL136["FL-136"]
    FL137["FL-137"]
    FL138["FL-138"]
    FL139["FL-139"]
    FL140["FL-140"]
  end
  subgraph EPIC19["EPIC-19 Patient documents"]
    FL141["FL-141"]
    FL142["FL-142"]
    FL143["FL-143"]
    FL144["FL-144"]
    FL145["FL-145"]
  end
  FL135 --> FL136
  FL136 --> FL137
  FL137 --> FL139
  FL138 --> FL139
  FL136 --> FL140
  FL141 --> FL142
  FL142 --> FL143
  FL142 --> FL144
  FL143 --> FL145
  FL144 --> FL145
```

### Phase 6

```mermaid
flowchart LR
  subgraph EPIC13["EPIC-13 Healthcare proof on invented data"]
    FL088["FL-088"]
    FL089["FL-089"]
    FL090["FL-090"]
    FL091["FL-091"]
    FL092["FL-092"]
    FL093["FL-093"]
    FL094["FL-094"]
    FL095["FL-095"]
  end
  subgraph EPIC14["EPIC-14 Clinical facts on invented data"]
    FL096["FL-096"]
    FL097["FL-097"]
    FL098["FL-098"]
    FL099["FL-099"]
    FL100["FL-100"]
  end
  subgraph EPIC16["EPIC-16 Patient rights and patient identity on invented data"]
    FL111["FL-111"]
    FL112["FL-112"]
    FL113["FL-113"]
    FL114["FL-114"]
    FL115["FL-115"]
    FL116["FL-116"]
    FL117["FL-117"]
    FL118["FL-118"]
  end
  subgraph EPIC20["EPIC-20 Customer support on invented data"]
    FL146["FL-146"]
    FL147["FL-147"]
    FL148["FL-148"]
    FL149["FL-149"]
    FL150["FL-150"]
    FL151["FL-151"]
    FL152["FL-152"]
  end
  subgraph EPIC21["EPIC-21 Personal business memory on invented data"]
    FL153["FL-153"]
    FL154["FL-154"]
    FL155["FL-155"]
    FL156["FL-156"]
    FL157["FL-157"]
    FL158["FL-158"]
    FL159["FL-159"]
    FL160["FL-160"]
    FL161["FL-161"]
  end
  subgraph EARLIER["Earlier phases"]
    FL027["FL-027"]
    FL070["FL-070"]
  end
  FL088 --> FL089
  FL070 --> FL090
  FL089 --> FL091
  FL095 --> FL092
  FL091 --> FL092
  FL092 --> FL093
  FL027 --> FL093
  FL093 --> FL094
  FL090 --> FL095
  FL094 --> FL096
  FL096 --> FL097
  FL094 --> FL098
  FL098 --> FL099
  FL099 --> FL100
  FL097 --> FL100
  FL111 --> FL112
  FL112 --> FL115
  FL115 --> FL116
  FL113 --> FL117
  FL114 --> FL118
  FL116 --> FL118
  FL117 --> FL118
  FL146 --> FL147
  FL148 --> FL149
  FL146 --> FL150
  FL147 --> FL151
  FL149 --> FL151
  FL150 --> FL151
  FL150 --> FL152
  FL153 --> FL154
  FL154 --> FL155
  FL156 --> FL158
  FL157 --> FL159
  FL158 --> FL159
  FL155 --> FL160
  FL158 --> FL160
  FL159 --> FL160
  FL158 --> FL161
```

## What can start when

Work items grouped by how many steps of prerequisites lie behind them. Every item in a step can proceed at the same time as the others in that step, once its own prerequisites are complete.

| Step | Work items |
|---|---|
| 1 | FL-001, FL-088, FL-101, FL-102, FL-111, FL-113, FL-114, FL-119, FL-122, FL-124, FL-131, FL-135, FL-138, FL-141, FL-146, FL-148, FL-153, FL-156, FL-157 |
| 2 | FL-002, FL-004, FL-040, FL-089, FL-103, FL-104, FL-105, FL-112, FL-117, FL-120, FL-123, FL-132, FL-136, FL-142, FL-147, FL-149, FL-150, FL-154, FL-158 |
| 3 | FL-005, FL-022, FL-030, FL-091, FL-106, FL-115, FL-121, FL-125, FL-133, FL-137, FL-140, FL-143, FL-144, FL-151, FL-152, FL-155, FL-159, FL-161 |
| 4 | FL-006, FL-013, FL-107, FL-116, FL-126, FL-134, FL-139, FL-145, FL-160 |
| 5 | FL-007, FL-018, FL-019, FL-026, FL-108, FL-109, FL-118, FL-127 |
| 6 | FL-012, FL-027, FL-056, FL-110, FL-128 |
| 7 | FL-008, FL-011, FL-014, FL-020, FL-028, FL-029, FL-031, FL-032, FL-067, FL-129, FL-130 |
| 8 | FL-009, FL-010, FL-021, FL-041, FL-068, FL-075 |
| 9 | FL-015, FL-023, FL-025, FL-044, FL-077, FL-086 |
| 10 | FL-016, FL-017, FL-024, FL-046, FL-047, FL-069, FL-087 |
| 11 | FL-033, FL-034, FL-039, FL-045, FL-052, FL-061, FL-076 |
| 12 | FL-049, FL-057, FL-058, FL-063, FL-072, FL-078 |
| 13 | FL-035, FL-055 |
| 14 | FL-036, FL-042, FL-065, FL-066 |
| 15 | FL-037, FL-043, FL-059, FL-060 |
| 16 | FL-003, FL-038, FL-048, FL-070 |
| 17 | FL-050, FL-053, FL-073, FL-074, FL-090 |
| 18 | FL-054, FL-062, FL-064, FL-071, FL-079, FL-095 |
| 19 | FL-051, FL-080, FL-092 |
| 20 | FL-081, FL-093 |
| 21 | FL-082, FL-083, FL-094 |
| 22 | FL-084, FL-096, FL-098 |
| 23 | FL-085, FL-097, FL-099 |
| 24 | FL-100 |

The first work item is [FL-001](epics/EPIC-01.md#fl-001-scaffold-the-pnpm-workspace-with-one-check-command), the scaffold. Nothing else can start before it.

## Traceability

Every requirement can be followed to the work that delivers it and the evidence that proves it:

requirement → capability → epic → work item → implementation reference → acceptance criteria → validation evidence

- Requirements, with the work items that deliver each: [`REQUIREMENTS.md`](../product/REQUIREMENTS.md).
- Capabilities, with the requirements each satisfies and the epic that owns it: [`CAPABILITIES.md`](../product/CAPABILITIES.md).
- Acceptance criteria, validation and completion evidence: in each work item.

The implementation reference and the validation evidence are filled in when a work item is completed. [`README.md`](README.md) has a worked example.

## Consistency report

Checked by script on 2026-11-15, over every epic file and the product documents.

| Check | Result |
|---|---|
| Work-item identifiers are unique and run from FL-001 to FL-077 with none missing | Pass |
| Every dependency names an existing work item | Pass |
| The dependency graph has no cycle | Pass |
| No work item depends on one in a later phase | Pass |
| Each epic's summary table agrees with its work items | Pass |
| Every work item has every field of the template and at least one acceptance criterion | Pass |
| Every status is `Pending`, `Completed` or `Under Review` | Pass |
| Every relative link resolves to an existing file | Pass |
| Every requirement cited exists, and every requirement is delivered by a work item or owned by an epic | Pass |
| The work items listed per requirement agree with the work items' own requirement lists | Pass |

What the script cannot check, and a person must: that each acceptance criterion really proves its requirement, and that each work item fits one focused implementation session.

## Assumptions, open decisions and risks

### Assumptions

- The design in [`docs/architecture/`](../architecture/) is the starting point. Where a work item and a design document disagree, the design document is corrected first.
- The versions verified on 2026-11-13 in the [toolchain research](../research/technical/toolchain.md) are still installable when implementation starts. The scaffold is where that is proven.
- A work item is implemented in one session, with the check passing before it is marked `Completed`.

### Open decisions

| Decision | Where it is decided |
|---|---|
| The lane weights for rank fusion | FL-057, by measurement |
| The performance targets in REQ-35, and the tolerance they are judged with, until the first benchmark | FL-066 |
| The remaining details of purge: entity names, freed database pages | FL-047 |
| Whether text search is enough for checking that a function still exists, or a parser is needed | [EPIC-09](epics/EPIC-09.md), after FL-050 |
| Whether a reranking model is needed | [EPIC-05](epics/EPIC-05.md), after FL-057 |
| What must be decided before phases 4 to 6 have work items | The "Open decisions" sections of [EPIC-10](epics/EPIC-10.md), [EPIC-11](epics/EPIC-11.md) and [EPIC-12](epics/EPIC-12.md) |
| Everything the research could not verify | [`OPEN-QUESTIONS.md`](../research/OPEN-QUESTIONS.md) |

### Risks

- **Apple Silicon is unconfirmed.** The native SQLite modules have run only on Linux. FL-002 runs the check on macOS arm64 and FL-038 confirms it on the owner's machine.
- **Conflict detection accuracy is unknown.** No project studied publishes it. Phase 2 measures it on the scenario set before relying on it (FL-041, FL-042).
- **The free baseline.** Claude Code and Codex ship file-based memory. Phase 1 must show something those files cannot: an answer that changes with the as-of date, and a fact's history.
- **Merging retrieval lanes can hurt.** A small test found keyword and vector results fused at equal weight scored below vector search alone. FL-033 and FL-057 exist because of it.
- **Dependencies that move.** `sqlite-vec` is before version 1, and two projects studied failed to start after an unpinned dependency changed. Versions are pinned exactly and the smoke test starts the server on every check.
- **Some work items may still be too large for one session.** An independent review led to seventeen splits. FL-012, FL-039, FL-041, FL-043, FL-064 and FL-066 remain doubtful. Each is split when it is picked up if that proves true; the first part keeps the identifier.
- **Three work items need the owner.** FL-039 and FL-069 need LLM responses recorded once with a real API key, and FL-038 needs a run on an Apple Silicon Mac. Each item says exactly what to run.

### Recommendations

- Start with FL-001. It proves the tooling decisions before any feature code exists.
- Do FL-002 straight after, so that every later work item is checked on macOS arm64 as well as Linux.
- Treat the storage contract suite (FL-012) and the timeline scenarios (FL-027) as the definition of correct, and write them before the code they judge.
