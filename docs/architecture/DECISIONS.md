# Decisions

The index of architecture decision records. Each record is short: what was decided, why, and what was rejected. A decision is changed by adding a new record that supersedes the old one, not by editing the old one.

| No. | Decision | Status |
|---|---|---|
| [0001](adr/0001-typescript-pnpm-monorepo-with-four-packages.md) | TypeScript in one pnpm monorepo with three packages and one app | Accepted |
| [0002](adr/0002-built-from-scratch.md) | Built from scratch, not on an existing memory project | Accepted |
| [0003](adr/0003-dependencies-point-inward-with-manual-injection.md) | Dependencies point inward and are passed as arguments | Accepted |
| [0004](adr/0004-zod-schemas-and-result-values.md) | Zod schemas are the source of types, and failures are Result values | Accepted |
| [0005](adr/0005-sqlite-first-with-hand-written-sql.md) | SQLite first, with hand-written SQL and no ORM | Accepted |
| [0006](adr/0006-facts-change-only-by-invalidation.md) | A fact row changes only by being invalidated once | Accepted |
| [0007](adr/0007-timestamps-as-fixed-width-utc-text.md) | Timestamps are fixed-width UTC text | Accepted |
| [0008](adr/0008-vector-search-on-a-plain-table.md) | Vector search runs on an ordinary table | Accepted |
| [0009](adr/0009-one-commit-writes-everything.md) | One commit method writes facts, sources, embeddings and audit entries | Accepted |
| [0010](adr/0010-conflicts-are-keyed-by-subject-and-predicate.md) | Conflicts are keyed by subject and predicate, with specific predicates | Accepted |
| [0011](adr/0011-namespace-on-every-row.md) | Every row belongs to a namespace | Accepted |
| [0012](adr/0012-purge-is-the-one-exception.md) | Purge is the one exception to keeping everything | Accepted |
| [0013](adr/0013-claude-behind-a-one-method-interface.md) | Claude is the default LLM, behind a one-method interface | Accepted |
| [0014](adr/0014-local-embeddings-with-bge-small.md) | Local embeddings with bge-small-en-v1.5 | Accepted |
| [0015](adr/0015-toolchain.md) | TypeScript 7, Biome, and no build step in development | Accepted |
| [0016](adr/0016-mcp-stdio-server-with-five-tools.md) | A stdio MCP server with five tools | Accepted |
| [0017](adr/0017-rank-fusion-in-typescript-with-time-filtering-in-each-lane.md) | Rank fusion in TypeScript, with the time filter inside each lane | Accepted |
| [0018](adr/0018-apache-2-licence.md) | Apache-2.0 licence | Accepted |
| [0019](adr/0019-writes-containing-a-secret-are-refused.md) | Writes that contain a recognisable secret are refused | Accepted |
| [0020](adr/0020-recall-defaults-chosen-by-measurement.md) | Recall defaults chosen by measurement: vector 1, keyword 0.5, graph 0, k 1 | Accepted |
| [0021](adr/0021-no-alias-table-merges-serve-as-aliases.md) | No alias table: merges serve as aliases | Accepted |
| [0022](adr/0022-remember-commits-each-correction-on-its-own.md) | `remember` commits each correction on its own | Accepted |
| [0023](adr/0023-the-agent-records-the-codebase-map.md) | The agent records the code base map as it explores | Accepted; its way in replaced by 0024 |
| [0024](adr/0024-maintenance-records-the-codebase-map.md) | Maintenance records the code base map from the repository | Accepted |
| [0025](adr/0025-the-project-is-named-kronomind.md) | The project is named Kronomind | Accepted |
| [0026](adr/0026-healthcare-proof-before-phase-4.md) | The healthcare proof comes before phase 4, on invented data, in `packages/adapters` | Accepted |
| [0027](adr/0027-a-negated-clinical-fact-is-a-specific-predicate.md) | A negated clinical fact is a specific predicate | Accepted |
| [0028](adr/0028-a-measured-value-is-a-fact-about-a-measurement-series.md) | A measured value is a fact about a measurement series, with a unit beside its value | Accepted |
| [0029](adr/0029-the-safeguards-come-before-postgres.md) | Caller identity, access control and read auditing come before Postgres | Accepted |
| [0030](adr/0030-a-caller-proves-who-they-are-with-a-hashed-bearer-token.md) | A caller proves who they are with a bearer token stored only as a hash; Hono serves HTTP | Accepted; two points superseded by 0033 |
| [0031](adr/0031-access-labels-sit-on-sources-and-facts-inherit-them.md) | Access labels sit on sources, facts inherit them, and the read path filters by them | Accepted |
| [0032](adr/0032-every-read-by-a-caller-is-recorded-in-a-read-log.md) | Every read by a caller is recorded in a read log, separate from the audit log | Accepted |
| [0033](adr/0033-a-token-is-looked-up-within-its-namespace.md) | A token is looked up within the namespace of the request, and found by its digest alone | Accepted |
| [0034](adr/0034-what-a-caller-sees-of-a-fact-it-may-read.md) | A caller sees only the sources it may read, and writes are not filtered | Accepted |
| [0035](adr/0035-a-read-is-answered-only-once-it-is-recorded.md) | A caller's read is answered only once it is recorded, and the caller travels in the dependencies | Accepted |
| [0036](adr/0036-an-annotation-is-linked-to-a-fact-and-travels-with-it.md) | An annotation is linked to a fact, never changes it, and travels with it in every read | Accepted |
| [0037](adr/0037-an-entity-merge-waits-for-a-person-under-human-approval.md) | Under human approval, an entity merge waits for a person as a proposal | Accepted |
| [0038](adr/0038-a-change-names-the-caller-it-was-made-for.md) | A change names the caller it was made for, once per change set | Accepted |
| [0039](adr/0039-the-postgres-store-lives-in-packages-storage.md) | The Postgres store lives in packages/storage, on node-postgres, and is tested when a database is given | Accepted |
| [0040](adr/0040-a-postgres-commit-holds-a-lock-on-its-namespace.md) | A Postgres commit holds a lock on its namespace while it checks the single-value rule | Accepted |
| [0041](adr/0041-postgres-lanes-choose-their-facts-before-reading-them.md) | The Postgres lanes choose their facts before reading them, the keyword lane ranks with ts_rank, and the vector scan stays exact | Accepted |
| [0042](adr/0042-an-approver-who-did-not-propose-decides-over-the-api.md) | A proposal is decided over the API by an approver who did not propose it, and a person's decision on a merge stands | Accepted |
| [0043](adr/0043-a-document-version-is-one-source-remembered-over-the-api.md) | A patient document's version is one source, remembered over the API | Accepted |
| [0044](adr/0044-a-python-worker-reads-documents-and-posts-their-text.md) | A Python worker reads documents and posts their text to the API | Accepted |
| [0045](adr/0045-a-dose-is-a-fact-about-one-patients-use-of-one-medication.md) | A dose is a fact about one patient's use of one medication | Accepted |
| [0046](adr/0046-a-predicate-may-override-its-domains-correction-policy.md) | A predicate may override its domain's correction policy | Accepted |
| [0047](adr/0047-a-purge-on-postgres-rewrites-the-tables-it-touched.md) | A purge on Postgres rewrites the tables it touched | Accepted |
| [0048](adr/0048-an-explanation-never-widens-who-reads-a-fact.md) | An explanation never widens who reads a fact | Accepted |
| [0049](adr/0049-an-entity-can-be-purged-by-name.md) | An entity can be purged by name | Accepted |
| [0050](adr/0050-a-predicate-may-say-which-values-it-takes.md) | A predicate may say which values it takes | Accepted |
| [0051](adr/0051-a-domain-declares-what-is-due.md) | A domain declares what is due, and the server's time zone decides when | Accepted |

## How the research questions were settled

The research left twelve decisions open in [`OPEN-QUESTIONS.md`](../research/OPEN-QUESTIONS.md), section B. This is where each one landed.

| Question | Outcome | Record |
|---|---|---|
| D-1 Supersession key | Subject and predicate, no qualifier | 0010 |
| D-2 Time filter before or after rank fusion | Before, inside each lane | 0017 |
| D-3 Missing bounds, sentinels and time format | Missing bounds allowed, no sentinels, fixed-width text | 0007, 0008 |
| D-4 Supersession link table or column | A column, set at invalidation | 0006 |
| D-5 How `valid_to` is closed | Invalidate and insert a copy | 0006 |
| D-6 Embedding model and dimensions | `bge-small-en-v1.5`, 384 | 0014 |
| D-7 Build setup | No build step in development | 0015 |
| D-8 Lint tool | Biome | 0015 |
| D-9 Node version floor | `^22.18.0 \|\| >=24` | 0015 |
| D-10 Invalidate never delete, versus purge | Purge as a narrow exception, built in phase 2 | 0012 |
| D-11 Graph expansion in phase 1 | One step, as the third lane | 0017 |
| D-12 Outcome labels for conflict detection | Four: duplicate, succession, correction, unrelated. Confirmed or changed in phase 2 against the eval set | [`INTERFACES.md`](INTERFACES.md) |

## Proposed in research and left out

Each of these was recommended by a research document for the first schema and is deferred, because it is an added column or table and nothing uses it yet. Only the first, and the usage counters in the second, are under "Planned additions" in [`SCHEMA.md`](SCHEMA.md). The others are recorded here only, and each is designed when the need named beside it arrives.

- Entity merge and alias tables: phase 3.
- Usage counters, a retrieval log and a pinned flag: phase 3.
- Line spans and span hashes on sources: when file sources are ingested.
- A qualifier in the conflict key: when a domain needs it.
- Nine entity types and fourteen predicates: the first domain starts with the few its eval scenarios use.
- A separate supersession table with four kinds: the kind is recorded in the audit log.

## Confirmed with the owner

Before the roadmap was written, the owner confirmed eight points of this design in a review session on 2026-11-14: that facts change only by invalidation (0006); that conflicts are keyed by subject and predicate with specific predicates (0010); that phase 1 enforces the single-value rule but leaves resolving a conflict to the agent, with detection and resolution in phase 2; one required, configured namespace per server (0011); five MCP tools with one tool for a fact that is wrong or out of date (0016); TypeScript 7 with Biome and no build step in development (0015); keeping source text and refusing writes that contain a recognisable secret (0019); and the size of the local embedding runtime for phase 1 (0014).
