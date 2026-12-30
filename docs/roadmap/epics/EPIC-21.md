# EPIC-21: Personal business memory on invented data

| | |
|---|---|
| Status | Pending |
| Phases | 6 |
| Packages | `packages/core`, `packages/graph-rag`, `packages/maintenance`, `packages/storage`, `packages/adapters`, `apps/mcp-server` |
| Requirements | REQ-34 |

Terms in bold are defined in [`GLOSSARY.md`](../../../GLOSSARY.md). Where another document disagrees with [`INTERFACES.md`](../../architecture/INTERFACES.md), `INTERFACES.md` wins.

The third **domain adapter** of [EPIC-12](EPIC-12.md) for a new field of use, after healthcare and customer support: the single-user variant of its domain 5. Planned with the owner in three `grilling` rounds on 2026-12-30; the owner accepted every recommendation. **Every person, company and note is invented.** It is not ready for real notes, and nothing here establishes that a use of it complies with any regulation.

## Outcome

One person types what happened: who works where, what was promised to whom, and by when. Memory answers what is due and what is late, keeps the old date when a date moves, and does not take an idea for a promise. When a person asks to be forgotten, their name goes too, in this domain and in every other.

## What was decided

| Decision | Where |
|---|---|
| Typed notes and chat only. A transcript made elsewhere can be pasted in as text | Round 1 |
| People, companies, commitments and deals. Agreements and meetings wait for a scenario that needs them | Round 1 |
| A **commitment** made is a fact; an idea or a wish is not. The rule is in this domain's instructions, so the shared rules and the recordings do not change | Round 1 |
| A predicate may have a **value rule**, so that a due date is a date | Round 1, [ADR 0050](../../architecture/adr/0050-a-predicate-may-say-which-values-it-takes.md) |
| A **due list** that the domain declares, a read-only tool, a report of what is late, and one time zone setting | Rounds 1 and 3, [ADR 0051](../../architecture/adr/0051-a-domain-declares-what-is-due.md) |
| Facts change at once; a merge of two people or companies waits for a person | Round 1 |
| An entity can be **purged** by name, in every domain and on both databases, by a command that first shows what it would do | Rounds 1 to 3, [ADR 0049](../../architecture/adr/0049-an-entity-can-be-purged-by-name.md) |
| A person is named by the fullest name in the text, with the company in brackets when two share it. "Anna" alone stays "Anna": memory does not guess | Round 2 |
| A person and a company of one name are never one entity | Round 2 |
| The writer is the person `Me` | Round 2 |
| A commitment is named by its thing and its company, such as "Northwind website quote", never by a person, so that a new date finds the old one and the name outlives a purge of the person | Round 2 |
| "By Friday" is that Friday, and late from Saturday. "Soon" and "next week" give no date | Round 3 |
| Invented data only, until a real model has been measured and the owner decides separately | Round 3 |

## Scope

- What the design of an entity purge rests on, and what the GDPR says about personal notes (FL-153).
- Purging an entity, and its command (FL-154, FL-155).
- Value rules (FL-156) and the time zone (FL-157).
- The domain (FL-158), and the due list with its report (FL-159).
- Six invented stories (FL-160), a measurement of a real model (FL-161), and a review of the epic.

## Out of scope

- Voice, transcription and recorded calls. Laws on recording calls are unread (Q-65).
- Agreements, meetings, reminders that are sent, and a calendar.
- The due list over the HTTP API: one person uses the MCP server on their own computer.
- More than one person's memory in one namespace.

## Boundaries and constraints

- **Only the adapter knows the domain** (REQ-31).
- **Invalidate, never delete; purge is the one exception.** It gains a target, not a second exception.
- **The other domains do not change**, nor do their recordings.
- **Invented data only.**

## Dependencies

| Epic | Why |
|---|---|
| [EPIC-08](EPIC-08.md) | Automatic correction and purge |
| [EPIC-09](EPIC-09.md) | Maintenance jobs and entity merges |
| [EPIC-10](EPIC-10.md) | Postgres |
| [EPIC-20](EPIC-20.md) | Purge on Postgres |

## Success criteria

- The six stories pass in replay on every check, on SQLite and on Postgres, with a staleness rate and a false invalidation rate of 0.
- After a person is purged and the files are cleared, their name is in no file of the SQLite database and in no table of the Postgres one, except in a text about somebody else that the command lists for the person to judge, and the command names what it could not reach.
- Every unfinished commitment is in the answer of the due list, however many there are.
- A search of `core`, `graph-rag`, `maintenance` and the stores finds no name of the domain outside test data.
- `pnpm check` passes with and without a Postgres database.

## Open decisions

| Decision | What is known |
|---|---|
| How well a real model reads notes into this domain | Q-99. No working API key was available, so the stories use answers written by hand |
| Whether it may hold real notes | The owner decides once FL-161 has numbers, with professional advice on the legal part (Q-61). Business notes do not look exempt as "purely personal" on a plain reading ([research](../../research/industries/personal-notes-and-gdpr.md), P2) |
| How two people of one name are told apart when a note gives no company | Memory joins them. The writer adds the company; nothing detects that they are two |

## Work items

| ID | Title | Phase | Depends on | Status |
|---|---|---|---|---|
| FL-153 | Whether a name can be purged, and what the GDPR says about personal notes | 6 | None | Completed |
| FL-154 | Purging an entity in every store | 6 | FL-153 | Completed |
| FL-155 | The command that purges an entity | 6 | FL-154 | Completed |
| FL-156 | A value rule on a predicate | 6 | None | Completed |
| FL-157 | The server's time zone | 6 | None | Completed |
| FL-158 | The personal business domain | 6 | FL-156 | Completed |
| FL-159 | The due list, and the report of what is late | 6 | FL-157, FL-158 | Completed |
| FL-160 | Six invented stories | 6 | FL-155, FL-158, FL-159 | Completed |
| FL-161 | A real model reads invented notes | 6 | FL-158 | Pending |

### FL-153: Whether a name can be purged, and what the GDPR says about personal notes

| | |
|---|---|
| Status | Completed |
| Phase | 6 |
| Depends on | None |
| Requirements | REQ-34 |
| Components | `spikes/`, `docs/research/` |

**Objective.** The design of the entity purge rests on something that was run, and the epic says nothing about personal use that the regulation does not say.

**Background.** Q-84 asks for a spike like `spikes/purge`. Q-61 asks for the articles to be read in the official text.

**Outcome.** A spike on both databases, a research document, and [ADR 0049](../../architecture/adr/0049-an-entity-can-be-purged-by-name.md).

**Scope.**
- The spike `spikes/purge-entity`.
- GDPR Art. 2, 5, 9 and 30, and recital 18.

**Non-goals.**
- The write-ahead log of Postgres, which `spikes/purge-postgres` settled.
- Laws on recording calls (Q-65).

**Functional requirements.**
1. The spike says after each step in which files the old name is.
2. The research quotes the text and labels each finding.

**Technical requirements.**
- The spike applies the project's migrations unchanged, plus a draft.

**Constraints.**
- Invented data only.

**Acceptance criteria.**
- [x] The spike runs on SQLite and on Postgres, and its README records the result.
- [x] Q-61 and Q-84 say what was found and what is left.

**Validation.** The spike's output.

**Completion evidence.** The commits and the spike's output.

**Recorded evidence.** On 2026-12-30 in a cloud session on Linux x64, with SQLite 3.54.1 and PostgreSQL 18.7. The [spike's README](../../../spikes/purge-entity/README.md) has the table: `VACUUM` alone clears a name from a SQLite file, and Postgres needs the `entity` table added to what the purge command rewrites today. Both triggers refused the four changes they should. The regulation was read in its official text ([personal-notes-and-gdpr.md](../../research/industries/personal-notes-and-gdpr.md)): the exemption for personal use is for an activity "with no connection to a professional or commercial activity", so the domain is not called exempt. Q-61 keeps its legal part.

### FL-154: Purging an entity in every store

| | |
|---|---|
| Status | Completed |
| Phase | 6 |
| Depends on | FL-153 |
| Requirements | REQ-34 |
| Components | `packages/core`, `packages/storage` |

**Objective.** An entity's name and everything about it can be removed, once, with a record that it was there.

**Background.** [ADR 0049](../../architecture/adr/0049-an-entity-can-be-purged-by-name.md), 1 to 6. The purge of a source exists (FL-061) and stays as it is.

**Outcome.** Two operations in `core`: one that works out what a purge would cover and changes nothing, and `purgeEntity`, which does it.

**Scope.**
- `purge_content` with an entity as its target, in the in-memory, SQLite and Postgres stores.
- Migration `0021` for both databases.
- A read that finds every row holding one of a list of names.
- The names in a proposal's new entities, which the purge of a source left behind.

**Non-goals.**
- The command (FL-155).
- Undoing a purge.

**Functional requirements.**
1. The set is closed as ADR 0049, 3 says, whatever the number of rounds it takes.
2. A purged entity is found by no name, is not listed, is not merged and takes no new fact.
3. The same name can be recorded again, as a new entity.
4. A purge is refused when a fact about the entity was recorded since the set was worked out, and changes nothing.
5. Purging what is already purged changes nothing and writes no audit entry.

**Technical requirements.**
- The contract suite holds the behaviour of the three stores.
- The match of names is one function in `core`.

**Constraints.**
- [Data rules](../../../.claude/rules/data.md): a released migration is never edited.
- No domain name in `core` or a store.

**Acceptance criteria.**
- [x] The contract suite shows requirements 2 to 5 on every store.
- [x] A test shows a fact about someone else kept when it holds no name, and purged when it does.
- [x] A test shows an entity purged with the one merged into it, and one whose merge was undone left alone.
- [x] The triggers refuse a rename, a second purge and a purge before the facts.

**Validation.** `pnpm check` with and without Postgres.

**Completion evidence.** The commits and the `pnpm check` output.

**Recorded evidence.** On 2026-12-30 in a cloud session on Linux x64, with SQLite 3.54.1 and PostgreSQL 18.7. `effeb63` adds `purgeEntity` and `planEntityPurge` to `packages/core`, migration `0021_purge_entity.sql` for both databases, and `findNameMentions` to the store interface; `14c6571` fixes a lint error that `effeb63` was committed with. The contract suite has seven new cases, N1 to N7, which the in-memory, SQLite and Postgres stores pass: they show requirements 2 to 5. `purge-entity.test.ts` shows a fact about someone else kept when it holds no name and purged when it does, an entity purged with those merged with it in either direction, and one whose merge was undone left alone. On SQLite a test shows the trigger refusing a rename, a change of type, a purge before the facts, a second purge and a deletion; and on both databases one shows the name in no byte of the files once they are cleared. Purging the source of a proposal now also removes the names of the entities it would create, which it left behind before (N2). `pnpm check` with Postgres: `2145 passed | 7 skipped (2152)`.

### FL-155: The command that purges an entity

| | |
|---|---|
| Status | Completed |
| Phase | 6 |
| Depends on | FL-154 |
| Requirements | REQ-34 |
| Components | `apps/mcp-server`, `packages/storage` |

**Objective.** A person can see what a purge of an entity would remove, and then remove it.

**Background.** [ADR 0049](../../architecture/adr/0049-an-entity-can-be-purged-by-name.md), 7 and 8. The command `purge source` is the pattern (FL-072, FL-149).

**Outcome.** `purge entity <type> <name> --reason <reason> [--also-named <name>]... [--confirm]`, on SQLite and on Postgres.

**Scope.**
- The command, with its preview.
- Clearing the `entity` table on Postgres.

**Non-goals.**
- A tool or a route.
- A question on the terminal: a second run with `--confirm` is the confirmation, so that a script and a person do the same.

**Functional requirements.**
1. Without `--confirm` it changes nothing, and prints what would be purged, what would be kept from the same texts, and what else holds a name.
2. With it, it purges, prints identifiers and no text, clears the files, and says what it could not reach.
3. An unknown entity answers `not_found`.
4. It says that it looked only for the names given.

**Technical requirements.**
- It calls the operations of FL-154 and adds no rule of its own.

**Constraints.**
- No agent can call it.

**Acceptance criteria.**
- [x] A child-process test shows that a preview changes nothing and that `--confirm` purges.
- [x] After the command, the name is in no file of the SQLite database, and in no table of the Postgres one.
- [x] The README describes the command and its limits.

**Validation.** `pnpm check` with and without Postgres.

**Completion evidence.** The commits and the `pnpm check` output.

**Recorded evidence.** On 2026-12-30 in a cloud session on Linux x64. `d0eb349` adds `purge entity <type> <name> --reason <reason> [--also-named <name>]... [--confirm]`. `purge-command.test.ts` runs it as a child process: without `--confirm` it prints what would be erased, kept and left, and the database and its audit log are unchanged; with it, two people of one invented name are erased, the output holds no name, and the name is in no table and no byte of the SQLite file, and in no file of a Postgres database of its own, whose `entity` table is now one of the five rewritten. An unknown name is `not_found`; confirmed, it still clears the files, so that running the same purge again finishes a clearing that could not finish. The root `README.md` and `apps/mcp-server/README.md` describe the command and its limits. `pnpm check` with Postgres: `2145 passed | 7 skipped (2152)`.

### FL-156: A value rule on a predicate

| | |
|---|---|
| Status | Completed |
| Phase | 6 |
| Depends on | None |
| Requirements | REQ-34 |
| Components | `packages/core`, `packages/graph-rag` |

**Objective.** A due date is always a date, and a state is always one the program knows.

**Background.** [ADR 0050](../../architecture/adr/0050-a-predicate-may-say-which-values-it-takes.md).

**Outcome.** `PredicateDefinition` may carry a value rule, checked on every write.

**Scope.**
- The two rules, the check, the reason `value_not_accepted`, and the line in the extraction instructions.

**Non-goals.**
- Rules for numbers or units.
- Checking stored facts again.

**Functional requirements.**
1. A given fact that breaks its rule is `invalid_input`, and the message says what is accepted.
2. A fact read from a text that breaks it is skipped, and the others are recorded.
3. A date that does not exist, such as `2027-02-30`, is refused.
4. A predicate with no rule behaves as before, and its extraction instructions do not change by a byte.

**Technical requirements.**
- One function in `core` checks a value; the use cases and `prepareFactDrafts` call it.

**Constraints.**
- The recordings of the other domains stay valid.

**Acceptance criteria.**
- [x] A test for each requirement.
- [x] A test shows a replacement through `changeFact` refused.

**Validation.** `pnpm check` with and without Postgres.

**Completion evidence.** The commits and the `pnpm check` output.

**Recorded evidence.** On 2026-12-30 in a cloud session on Linux x64. `70770d5` adds the optional `valueRule` of a predicate and one check, `findValueProblem`, in `packages/core`, which the operations, `recordStructuredFacts`, `changeFact` and `remember` call. `value-rule.test.ts` in `core`, in its `operations/` and in `packages/graph-rag` shows a given fact refused with what is accepted, a fact read from a text skipped with `value_not_accepted` while the others are recorded, `2027-02-30` refused, a predicate with no rule taking anything, and a replacement through `changeFact` refused under both correction policies with no proposal stored. `extract-facts.test.ts` shows the instructions differing only on the line of a predicate with a rule. The recordings of the other domains replay unchanged. `pnpm check` with Postgres: `2162 passed | 7 skipped (2169)`.

### FL-157: The server's time zone

| | |
|---|---|
| Status | Completed |
| Phase | 6 |
| Depends on | None |
| Requirements | REQ-34 |
| Components | `apps/mcp-server`, `packages/graph-rag`, `packages/core` |

**Objective.** "Tomorrow" is the writer's tomorrow.

**Background.** [ADR 0051](../../architecture/adr/0051-a-domain-declares-what-is-due.md), 5.

**Outcome.** `KRONOMIND_TIME_ZONE`, read by the server and its commands.

**Scope.**
- The setting, the day it is in a time zone, and the local day in the extraction input.

**Non-goals.**
- A time zone for `as_of`, `valid_from` or the HTTP API.

**Functional requirements.**
1. An unknown time zone stops the server with a message that names the setting.
2. Without the setting it is UTC.
3. At 04:30 UTC on 8 January, the day in New York is 7 January.
4. The extraction input of a domain with no due list, on a server with no setting, does not change by a byte.

**Technical requirements.**
- Node.js's own `Intl` finds the day. No date library.

**Constraints.**
- The recordings of the other domains stay valid.

**Acceptance criteria.**
- [x] A test for each requirement.
- [x] A test shows the right day on both sides of a change to summer time.

**Validation.** `pnpm check` with and without Postgres.

**Completion evidence.** The commits and the `pnpm check` output.

**Recorded evidence.** On 2026-12-30 in a cloud session on Linux x64. `70770d5` adds `KRONOMIND_TIME_ZONE` and `calendarDayIn`, which asks the `Intl` of Node.js. `read-configuration.test.ts` shows an unknown name stopping the server with a message that names the setting, and none set by default. `calendar-day.test.ts` shows 04:30 UTC on 8 January as 7 January in New York, and the right day in Berlin on both sides of both changes of summer time in 2027. `extract-facts.test.ts` shows the writer's day in the extraction input with a time zone, the day in UTC without one under a domain with a due list, and the input unchanged byte for byte otherwise. `pnpm check` with Postgres: `2162 passed | 7 skipped (2169)`.

### FL-158: The personal business domain

| | |
|---|---|
| Status | Completed |
| Phase | 6 |
| Depends on | FL-156 |
| Requirements | REQ-34 |
| Components | `packages/adapters`, `packages/core`, `packages/graph-rag`, `packages/maintenance` |

**Objective.** One person's people, companies, commitments and deals are a domain.

**Background.** Rounds 1 and 2: what the domain holds and how things are named.

**Outcome.** `KRONOMIND_DOMAIN=personal_business`.

**Scope.**
- Entity types `person`, `company`, `commitment` and `deal`.
- Predicates `works_at`, `promised`, `promised_to`, `due_on`, `has_status` and `deal_with`.
- A domain may keep its entity types apart, so that a person and a company of one name are never one entity.

**Non-goals.**
- Agreements, meetings, voice and call recordings.
- Any claim that the domain is ready for real notes.

**Functional requirements.**
1. `due_on` takes a calendar date, and `has_status` one of `open`, `done`, `cancelled`, `won` and `lost`.
2. Changes to facts are automatic; an entity merge waits for a person.
3. The instructions say that a commitment made is a fact and an idea is not, that the writer is `Me`, that a person is named by the fullest name in the text, and that a commitment is named by its thing and its company, never by a person.
4. Two names of different types are neither joined when recorded nor proposed as duplicates.

**Technical requirements.**
- A domain is data; the option to keep types apart is one optional field of `Domain`.

**Constraints.**
- Only the adapter knows the domain (REQ-31).
- Invented data only.

**Acceptance criteria.**
- [x] A test for each requirement.
- [x] The other three domains behave as before.
- [x] A search of `core`, `graph-rag`, `maintenance` and the stores finds no name of the domain outside test data.

**Validation.** `pnpm check` with and without Postgres.

**Completion evidence.** The commits and the `pnpm check` output.

**Recorded evidence.** On 2026-12-30 in a cloud session on Linux x64. `ff4f751` adds `personalBusinessDomain`, chosen with `KRONOMIND_DOMAIN=personal_business`, and the optional field `keepsEntityTypesApart` of a domain. `personal-business-domain.test.ts` shows which values `due_on` and `has_status` take, every predicate automatic with the domain itself under human approval, a person and a company of one name as two entities, and the rules the instructions state. `resolve-entities.test.ts` and `find-duplicate-entities.test.ts` show both sides of `keepsEntityTypesApart`. A search of `core`, `graph-rag`, `maintenance` and `storage` for `personal_business`, `promised`, `due_on`, `deal_with` and `commitment` finds nothing outside test data. That the model follows the instructions is not shown here: FL-161 measures it. `pnpm check` with Postgres: `2185 passed | 7 skipped (2192)`.

### FL-159: The due list, and the report of what is late

| | |
|---|---|
| Status | Completed |
| Phase | 6 |
| Depends on | FL-157, FL-158 |
| Requirements | REQ-34 |
| Components | `packages/core`, `packages/graph-rag`, `packages/maintenance`, `apps/mcp-server` |

**Objective.** "What is due this week, and what is late?" has a complete answer.

**Background.** [ADR 0051](../../architecture/adr/0051-a-domain-declares-what-is-due.md), 1 to 4.

**Outcome.** The use case `listDue`, the tool `list_due`, and a maintenance job that reports what is late.

**Scope.**
- The declaration on `Domain`, the use case, the tool and the job.

**Non-goals.**
- A route of the HTTP API.
- Sending a reminder.

**Functional requirements.**
1. It returns every unfinished thing due up to a day, today when none is given, soonest first, each with its date, whether it is late, and its current facts.
2. Things with no date are a separate list.
3. Something finished is in neither, whatever its date.
4. Something is late from the day after its date.
5. The tool is offered only by a server whose domain declares a due list.
6. The job changes nothing and flags each late thing.

**Technical requirements.**
- `listDue` and the job read the same function in `core`.

**Constraints.**
- The six other tools do not change.

**Acceptance criteria.**
- [x] A test for each requirement.
- [x] A test shows more things than one page of the store, all returned.
- [x] `MCP-TOOLS.md` describes the tool, and its parity test covers it.

**Validation.** `pnpm check` with and without Postgres.

**Completion evidence.** The commits and the `pnpm check` output.

**Recorded evidence.** On 2026-12-30 in a cloud session on Linux x64. `ff4f751` adds the due list of a domain, `listUnfinishedEntities` in `packages/core`, the use case `listDue`, the tool `list_due` and the maintenance job `report_late_entities`. `list-due.test.ts` in `packages/graph-rag` shows requirements 1 to 4, with 1,201 things in one answer and the same moment late in UTC and not in New York. `list-due.test.ts` in `apps/mcp-server` shows, on SQLite, the tool offered only under `personal_business`, its answer, a refused day, two merged commitments listed once with the facts of both, and the job flagging the one late commitment and changing no fact. `MCP-TOOLS.md` describes the tool. The parity test the epic speaks of did not exist, so `kronomind-tools.test.ts` gained one: every tool, its annotations and its input fields are those of the document. `pnpm check` with Postgres: `2185 passed | 7 skipped (2192)`.

### FL-160: Six invented stories

| | |
|---|---|
| Status | Completed |
| Phase | 6 |
| Depends on | FL-155, FL-158, FL-159 |
| Requirements | REQ-34 |
| Components | `apps/mcp-server/evals` |

**Objective.** The adapter is shown to keep one person's memory true.

**Background.** [`TESTING.md`](../../architecture/TESTING.md), the scenario format. EPIC-12 asks each adapter for a scenario set.

**Outcome.** Six scenarios about invented people and companies, in `apps/mcp-server/evals/scenarios-personal-business/`.

**Scope.**
- A due date moves: the new one holds, and the old one is in the history.
- A commitment becomes late, and leaves the list once it is done.
- "I might send a quote" is not a commitment.
- A note written late in the evening gets the writer's tomorrow.
- Two people called Anna Reyes stay apart.
- Anna is purged: her name is gone, and the fact about Ben is still there.

**Non-goals.**
- A real model's answers (Q-99). The scripted ones are written by hand and say so.

**Functional requirements.**
1. Each file starts with `# INVENTED DATA.`.
2. The set reports a staleness rate and a false invalidation rate.

**Technical requirements.**
- The runner calls the use cases the server calls.

**Constraints.**
- [Testing rules](../../../.claude/rules/testing.md): a scenario asserts on memory.

**Acceptance criteria.**
- [x] The six pass on SQLite, and on Postgres when a database is given.
- [x] Each fails when the rule it shows is broken by hand.

**Validation.** `pnpm check` with and without Postgres.

**Completion evidence.** The commits, the rates and the `pnpm check` output.

**Recorded evidence.** On 2026-12-30 in a cloud session on Linux x64. `16d9955` adds the six stories in `apps/mcp-server/evals/scenarios-personal-business/`, each starting with `# INVENTED DATA.`, with answers written by hand. They pass on SQLite and on PostgreSQL 18.7, with a staleness rate and a false invalidation rate of 0. Each was then run with its rule broken by hand, and failed: the due day held as many values, late from the day itself, done no longer a finished state, the rule on ideas taken out of the instructions, the day counted in UTC for the model and again for the list, names compared without their part in brackets, and every fact of a purged note purged. The story of the idea shows that the rule is sent to the model and that nothing else stores one; whether a model obeys it is FL-161. `pnpm check` with Postgres: `2212 passed | 7 skipped (2219)`.

The epic's code review, by two agents on the standards and the specification, found five defects, each first shown by a failing test and then fixed in `591029c` and `0966d62`. `purge entity --confirm` reported success without saying which texts still held the name; it now lists them, and what it could not reach. East of UTC, something done in the morning stayed late until 00:00 UTC. A day that moved twice on one day kept the first of the two; the fix is in `remember` and applies in every domain. The preview called a kept fact something else although it held the name without its part in brackets. The scorer of FL-161 counted a right day as wrong when only the name of the commitment was, and did not look for the word "ill". `pnpm check` with Postgres: `2218 passed | 7 skipped (2225)`.

### FL-161: A real model reads invented notes

| | |
|---|---|
| Status | Pending |
| Phase | 6 |
| Depends on | FL-158 |
| Requirements | REQ-34 |
| Components | `apps/mcp-server/evals` |

**Objective.** It is known how often a real model reads a note as the domain asks.

**Background.** As FL-152 for customer support. Three things rest on the model alone: that a commitment is told from an idea, that it is named without a person, and that a date is counted right.

**Outcome.** About 20 invented notes with the facts expected of each, a scorer, a recording command, and the numbers once a key works.

**Scope.**
- The notes, the scorer, the command, the run and the report.

**Non-goals.**
- Changing the domain, the prompt or the model. A finding becomes a proposal to the owner.
- Other models.

**Functional requirements.**
1. The notes and the facts expected are committed before any model reads them.
2. The report gives, for each kind of finding, how many times in how many readings.

**Technical requirements.**
- The run uses the default extraction model and records its answers.

**Constraints.**
- Invented data only.
- No made-up result stands in for a missing run.

**Acceptance criteria.**
- [x] The scorer's tests pass.
- [ ] The default model has read every note five times, and the numbers are recorded here.
- [ ] Q-99 says what was found.

**Validation.** `pnpm check`, and the recording command.

**Completion evidence.** The commits, the numbers and the tokens used.

**Progress.** `91820c9` adds 21 invented notes with the facts expected of each, the scorer with its tests, and the recording command, before any model has read a note. The report counts, for each run, facts found and unexpected, ideas stored as commitments, days wrong, people in the name of a commitment or a deal, private details in a fact, and commitments named alike in every note. No run was made: the key in this environment is refused with 401 (FL-152), so nothing is measured. The item waits for a working key, which only the owner can give. Then, from `apps/mcp-server`, with `ANTHROPIC_API_KEY` set for this command only:

```sh
pnpm run record:personal-notes
```

It makes 105 calls and prints the five reports. What remains after it: a replay test, the answer to Q-99, and the evidence.
