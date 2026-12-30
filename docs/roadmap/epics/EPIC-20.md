# EPIC-20: Customer support on invented data

| | |
|---|---|
| Status | Pending |
| Phases | 6 |
| Packages | `packages/core`, `packages/graph-rag`, `packages/maintenance`, `packages/storage`, `packages/adapters`, `apps/api`, `apps/mcp-server` |
| Requirements | REQ-34 |

Terms in bold are defined in [`GLOSSARY.md`](../../../GLOSSARY.md). Where another document disagrees with [`INTERFACES.md`](../../architecture/INTERFACES.md), `INTERFACES.md` wins.

The second **domain adapter** of [EPIC-12](EPIC-12.md) for a new field of use, after healthcare. Planned with the owner in `grilling` rounds 1 to 5 of EPIC-12, from 2026-12-23 to 2026-12-30; the owner accepted every recommendation. **Every company, customer and document is invented**, and nothing here establishes that a deployment complies with any regulation.

## Outcome

A support desk's memory: what a customer's account is, what the company's **business policies** say, and what the current answer to a question is. A new answer replaces the old one at once; a change to a business policy waits for an **approver**. An answer an agent reports as wrong is withdrawn. When a customer asks to be erased, a person can **purge** their transcript on Postgres as well as on SQLite, and the command says what it could not remove.

## What was decided

| Decision | Where |
|---|---|
| A predicate may override its domain's **correction policy** | [ADR 0046](../../architecture/adr/0046-a-predicate-may-override-its-domains-correction-policy.md) |
| The domain is `human_approval`; `works_at` and `has_answer` are `automatic`. Two customers or two accounts are then never merged without a person, and a predicate added later waits for a person until someone decides otherwise | Round 5, which changed an answer of round 3 |
| One entity for each kind of business policy, and one for each question, so that the conflict key needs no qualifier | Rounds 3 and 4, as [ADR 0045](../../architecture/adr/0045-a-dose-is-a-fact-about-one-patients-use-of-one-medication.md) did for a dose |
| A customer is named by customer number, never by personal name, because a purge leaves entity names (Q-84) | Round 5 |
| Feedback comes from a caller, never from a customer. The support system decides whether a customer's report is worth passing on | Round 3 |
| Purge stays a command a person runs, and gains Postgres. It is not a route of the API | Round 3 |
| No new kind of source: articles and policies use the documents route, and a transcript is a text | Round 3 |

## Scope

- A correction policy per predicate (FL-146).
- Feedback over the HTTP API (FL-147).
- The GDPR articles on correction and erasure read in the official text, a spike on what a purge leaves in a Postgres database, and an ADR (FL-148).
- The `purge` command on Postgres (FL-149).
- The customer support domain (FL-150).
- Five invented scenarios, run on both stores (FL-151), and a review of the epic.
- A measurement of a real model on invented support texts (FL-152), added on 2026-12-30 at the owner's request.

## Out of scope

- Purging an entity's name (Q-84).
- A route that purges, and feedback from a customer directly.
- Tickets, products, product versions, plans and agents as entities: no scenario uses them yet.
- Maintenance jobs on Postgres ([ADR 0039](../../architecture/adr/0039-the-postgres-store-lives-in-packages-storage.md)).
- Connectors to a ticket system.

## Boundaries and constraints

- **Only the adapter knows the domain** (REQ-31). No customer support name appears in `core`, `graph-rag` or a store.
- **No schema change.** A domain is data in code, and purge changes rows as it does today.
- **Writes go through one door** ([architecture rules](../../../.claude/rules/architecture.md)). Clearing old row versions is upkeep of the files, not a change to memory.
- **Invented data only.**

## Dependencies

| Epic | Why |
|---|---|
| [EPIC-08](EPIC-08.md) | Feedback, proposals and purge |
| [EPIC-10](EPIC-10.md) | The HTTP API and Postgres |
| [EPIC-11](EPIC-11.md) | Approvers |
| [EPIC-19](EPIC-19.md) | The documents route |

## Success criteria

- The five scenarios pass in replay on every check, on SQLite and on Postgres, with a staleness rate and a false invalidation rate of 0.
- In one domain, a new answer supersedes the old one at once while a new refund policy waits for an approver.
- After a purge on Postgres and the clearing that follows it, the purged text is in no file of the database, and the command names what it could not reach.
- A search of `core`, `graph-rag` and the stores finds no customer support name outside test data.
- `pnpm check` passes with and without a Postgres database.

## Open decisions

| Decision | What is known |
|---|---|
| How an entity's name is erased | Q-84. The domain names customers by number, but an instruction to a model is not a guarantee |
| How well a real model reads support texts into this domain | Q-98. No API key was available, so the scenarios use answers written by hand |

## Work items

| ID | Title | Phase | Depends on | Status |
|---|---|---|---|---|
| FL-146 | A correction policy per predicate | 6 | None | Completed |
| FL-147 | Feedback over the HTTP API | 6 | FL-146 | Completed |
| FL-148 | Erasure read in the official text, and what a purge leaves in Postgres | 6 | None | Completed |
| FL-149 | The purge command on Postgres | 6 | FL-148 | Completed |
| FL-150 | The customer support domain | 6 | FL-146 | Completed |
| FL-151 | Five invented support scenarios on both stores | 6 | FL-147, FL-149, FL-150 | Completed |
| FL-152 | A real model reads invented support texts | 6 | FL-150 | Pending |

### FL-146: A correction policy per predicate

| | |
|---|---|
| Status | Completed |
| Phase | 6 |
| Depends on | None |
| Requirements | REQ-34 |
| Components | `packages/core`, `packages/graph-rag`, `packages/maintenance` |

**Objective.** One domain can correct some facts at once and have a person approve changes to others.

**Background.** [ADR 0046](../../architecture/adr/0046-a-predicate-may-override-its-domains-correction-policy.md). The policy is read in six places today, each from `Domain.correctionPolicy`: `remember`, `changeFact`, `actOnFeedback`, `verifyAnchoredFacts`, `archiveUnusedFacts` and `findDuplicateEntities`.

**Outcome.** A predicate definition may carry a `correctionPolicy`. Every decision about one fact follows its predicate; an entity merge follows the domain.

**Scope.**
- The optional field on `PredicateDefinitionSchema`, and one function in `core` that answers which policy applies to a predicate.
- The five places that decide about one fact.

**Non-goals.**
- A policy per entity type or per source.
- Any change to the two existing domains.

**Functional requirements.**
1. With no policy on the predicate, the domain's applies.
2. With one, it applies to a conflict found by `remember`, a report through `changeFact`, feedback, a verification that contradicts a fact, and archiving, whichever way it differs from the domain's.
3. One text that changes two facts under different policies applies the one and proposes the other.
4. A merge follows the domain's policy.

**Technical requirements.**
- The five places call the function; none reads the two fields itself.

**Constraints.**
- `INTERFACES.md` shows the field, and `interfaces-parity.test.ts` holds it to the schema.

**Acceptance criteria.**
- [x] A test in each of the five places shows the predicate's policy winning over the domain's, both ways.
- [x] A test shows one `remember` that supersedes one fact and proposes a change to another.
- [x] A test shows a merge following the domain when a predicate differs.

**Validation.** `pnpm check`.

**Completion evidence.** The commits and the `pnpm check` output.

**Recorded evidence.** On 2026-12-30 in a cloud session on Linux x64 with PostgreSQL 18.7 and pgvector 0.8.7. In `50c6aec`, `c295560`, `e65ae10`. `chooseCorrectionPolicy` answers for the five places that decide about one fact; `findDuplicateEntities` keeps the domain's policy. `changeFact` now reads the stored fact before it decides, because the policy is that of the stored fact's predicate, not the replacement's. Seen to fail: with the function answering the domain's policy, 14 tests failed; with a merge following a predicate, its test failed. `pnpm check` with Postgres, its four parts run side by side: `Tests  2026 passed | 7 skipped (2033)`.

### FL-147: Feedback over the HTTP API

| | |
|---|---|
| Status | Completed |
| Phase | 6 |
| Depends on | FL-146 |
| Requirements | REQ-34 |
| Components | `apps/api`, `packages/transport-json` |

**Objective.** A support system can report that a recalled fact was right, wrong or out of date.

**Background.** Feedback exists through the MCP tool `give_feedback` only. A support desk is a server and uses the API.

**Outcome.** `POST /n/:namespace/facts/:factId/feedback` does for a caller what the tool does for an agent.

**Scope.**
- The route, with the feedback responder in the API's dependencies.
- The README of the API.

**Non-goals.**
- Feedback without a token, and any change to what feedback does.

**Functional requirements.**
1. The body is `{ signal, comment? }`, with the tool's limits. The answer is 201 with `feedback_id` and `follow_up`.
2. A fact the caller may not read answers as one that does not exist, and nothing is recorded.
3. The changes that follow name the caller in the fact's history.
4. The comment is recorded under the fact's own access: a caller who may not read the fact cannot read the comment.

**Technical requirements.**
- The handler translates, calls `giveFeedback`, and translates back. The shape is shared with the MCP tool through `transport-json`.

**Constraints.**
- [ADR 0034](../../architecture/adr/0034-what-a-caller-sees-of-a-fact-it-may-read.md) and [ADR 0038](../../architecture/adr/0038-a-change-names-the-caller-it-was-made-for.md).

**Acceptance criteria.**
- [x] Tests of the route cover each signal, the two policies, an unreadable fact, a missing fact and a body that is not valid.
- [x] The history of a fact retracted this way names the caller.

**Validation.** `pnpm check`.

**Completion evidence.** The commits and the `pnpm check` output.

**Recorded evidence.** On 2026-12-30 in a cloud session on Linux x64 with PostgreSQL 18.7. In `00212f2`, `c005d22`, `386c67b`. The route's tests are in `apps/api/src/give-feedback.test.ts`: each signal under each policy, an unreadable and a missing fact, four bodies that are not valid, and the caller named in the history of a retracted fact. `recordFeedback` had not checked that the caller may read the fact; it does now, and its test failed before. The comment's source has no access label of its own, as an annotation's has none ([ADR 0036](../../architecture/adr/0036-an-annotation-is-linked-to-a-fact-and-travels-with-it.md)), and no route of the API returns it. `pnpm check` with Postgres, its four parts run side by side: `Tests  2040 passed | 7 skipped (2047)`.

### FL-148: Erasure read in the official text, and what a purge leaves in Postgres

| | |
|---|---|
| Status | Completed |
| Phase | 6 |
| Depends on | None |
| Requirements | REQ-34 |
| Components | `docs/research`, `spikes/purge-postgres`, `docs/architecture/adr` |

**Objective.** The purge on Postgres rests on what the regulation says and on what was measured, not on what is commonly believed.

**Background.** Q-59 asks whether the GDPR articles match their mirrors. ADR 0012 measured what a purge leaves in a SQLite file; nobody has measured it for Postgres.

**Outcome.** A research document on GDPR Art. 16, 17 and 19, a spike, and [ADR 0047](../../architecture/adr/0047-a-purge-on-postgres-rewrites-the-tables-it-touched.md) on purge in Postgres.

**Scope.**
- The three articles, read in the Official Journal text.
- A spike that searches the files of a database for a purged text after each step.
- The ADR, with the list of what a purge does not reach.

**Non-goals.**
- Whether a purge satisfies Art. 17 (Q-64). That needs a professional.

**Functional requirements.**
1. The spike says where the text is after the purge, after `VACUUM`, after `VACUUM (FULL)`, and after the statistics are rebuilt.
2. It says what a program can learn when old rows could not be removed.

**Technical requirements.**
- PostgreSQL 18, with the project's own migrations read unchanged.

**Constraints.**
- [Engineering principles](../../../.claude/rules/engineering-principles.md), "Accuracy".

**Acceptance criteria.**
- [x] The spike runs with one command, and its README records the output.
- [x] Q-59 says what was read, and what was not.
- [x] The ADR is in `DECISIONS.md`.

**Validation.** Running the spike.

**Completion evidence.** The spike's output and the commits.

**Recorded evidence.** On 2026-12-30 in a cloud session on Linux x64 with PostgreSQL 18.7. In `c251b32`, `86f55c2`, `19ec0a2`. The [spike's README](../../../spikes/purge-postgres/README.md) has the output. A plain `VACUUM` left the text in `fact`, its keyword index and the statistics, against what was assumed when this item was planned. The articles were read in the Official Journal text from the EU Publications Office ([correction-and-erasure.md](../../research/industries/correction-and-erasure.md)), and Q-59 says so. [ADR 0047](../../architecture/adr/0047-a-purge-on-postgres-rewrites-the-tables-it-touched.md).

### FL-149: The purge command on Postgres

| | |
|---|---|
| Status | Completed |
| Phase | 6 |
| Depends on | FL-148 |
| Requirements | REQ-34 |
| Components | `packages/storage`, `apps/mcp-server` |

**Objective.** A person can purge a source of an API that runs on Postgres.

**Background.** ADR 0047. The store already purges on Postgres, which the contract suite covers; the command refuses to open one.

**Outcome.** `purge sources` and `purge source` work with `KRONOMIND_POSTGRES_URL`, and a purge is followed by the clearing ADR 0047 describes.

**Scope.**
- A function of `packages/storage` that clears what a purge leaves in the files of a Postgres schema, and says whether it finished.
- The command, its messages and the README.

**Non-goals.**
- The write-ahead log, backups and standbys, which a client cannot reach. The command names them.
- Maintenance or the MCP server on Postgres.

**Functional requirements.**
1. After a purge with no other transaction open, the text is in no file of the database.
2. When another transaction keeps old rows, or a table is locked or may not be cleared, the command says so, says what to do, and exits with 1. The purge itself stands.
3. Running the purge again on a purged source runs the clearing again.
4. On success it says what it cannot reach.

**Technical requirements.**
- SQL stays in `packages/storage`. The command never prints the connection string.

**Constraints.**
- [ADR 0012](../../architecture/adr/0012-purge-is-the-one-exception.md), [ADR 0039](../../architecture/adr/0039-the-postgres-store-lives-in-packages-storage.md).

**Acceptance criteria.**
- [x] A test on Postgres searches the files of the database for the purged text and finds it nowhere.
- [x] A test holds a snapshot open and sees the clearing reported as unfinished, then finished once it closes.
- [x] The command, run as a child process on Postgres, purges and reports.

**Validation.** `pnpm check` with a Postgres database.

**Completion evidence.** The commits and the `pnpm check` output with Postgres.

**Recorded evidence.** On 2026-12-30 in a cloud session on Linux x64 with PostgreSQL 18.7 and pgvector 0.8.7. In `dbb70c0`, `0c8c591`. `clear-purged-postgres-rows.test.ts` searches every file of a database of its own before and after; `purge-command.test.ts` runs the command as a child process, once with nothing in the way and once under an open snapshot, where it exits with 1 and finishes when run again. Seen to fail, each broken once by hand: a plain `VACUUM`, statistics not renewed, statistics not rewritten, old rows not reported, a skipped table not named. Under the load of the full suite the first version reported the statistics as unfinished, because a transaction that began a moment before keeps the newest old rows; the clearing now waits up to 5 seconds. The time it takes on a large memory was not measured.

### FL-150: The customer support domain

| | |
|---|---|
| Status | Completed |
| Phase | 6 |
| Depends on | FL-146 |
| Requirements | REQ-34 |
| Components | `packages/adapters`, `apps/api`, `apps/mcp-server` |

**Objective.** A server can be started for customer support.

**Background.** Rounds 3 to 5. The domain is data, as the two before it are.

**Outcome.** `KRONOMIND_DOMAIN=customer_support` selects it, in the API and in the MCP server.

**Scope.**
- Entity types `customer`, `account`, `business_policy` and `question`.
- Predicates, all single-valued: `works_at`, `has_terms` and `has_answer`.
- Extraction instructions: a customer is named by customer number, and a date is taken only from what the text says of the event.

**Non-goals.**
- The research's other names, until a scenario uses them.

**Functional requirements.**
1. The domain is `human_approval`; `works_at` and `has_answer` are `automatic`; `has_terms` follows the domain.
2. A new answer conflicts with the old one, and new refund terms never conflict with shipping terms.

**Technical requirements.**
- One module in `packages/adapters`.

**Constraints.**
- REQ-31.

**Acceptance criteria.**
- [x] Tests cover the policy of each predicate and the two conflicts of requirement 2.
- [x] Both apps start with the domain, and refuse an unknown one with a message that lists it.

**Validation.** `pnpm check`.

**Completion evidence.** The commits and the `pnpm check` output.

**Recorded evidence.** On 2026-12-30 in a cloud session on Linux x64. In `54c8833`. `customer-support-domain.test.ts` covers the policy of each predicate and both conflicts of requirement 2; each app's configuration test starts it under the domain and reads the name in the message that refuses an unknown one. The list of known domains was a copy in each app and is now one, `KNOWN_DOMAINS` of `packages/adapters`. That a customer is named by number rests on the extraction instructions alone (Q-98). `pnpm check` with Postgres, its four parts run side by side: `Tests  2058 passed | 7 skipped (2065)`.

### FL-151: Five invented support scenarios on both stores

| | |
|---|---|
| Status | Completed |
| Phase | 6 |
| Depends on | FL-147, FL-149, FL-150 |
| Requirements | REQ-34 |
| Components | `apps/mcp-server/evals`, `apps/api` |

**Objective.** The adapter is shown to keep a support desk's memory true.

**Background.** [`TESTING.md`](../../architecture/TESTING.md), the scenario format. EPIC-12 asks each adapter for a scenario set.

**Outcome.** Five scenarios about Example Co, an invented company, in `apps/mcp-server/evals/scenarios-customer-support/`.

**Scope.**
1. A new version of the refund policy waits for an approver, and the old terms hold until then.
2. An agent reports an answer as wrong, and it is retracted.
3. A release note gives a new answer from a date, and the old answer holds before it.
4. A customer moves to another account.
5. A customer asks to be erased, and every fact taken only from their transcript is purged.
- The steps `give_feedback` and `purge`, which the format does not have.

**Non-goals.**
- A real model's answers (Q-98). The scripted ones are written by hand and say so.

**Functional requirements.**
1. Each file starts with `# INVENTED DATA.`.
2. A purge step names its source by the text's locator.
3. The set reports a staleness rate and a false invalidation rate.

**Technical requirements.**
- The runner calls the use cases the server calls.

**Constraints.**
- [Testing rules](../../../.claude/rules/testing.md): a scenario asserts on memory.

**Acceptance criteria.**
- [x] The five pass on SQLite, and on Postgres when a database is given.
- [x] Each fails when the rule it shows is broken by hand.
- [x] A search finds no customer support name in `core`, `graph-rag` or a store.

**Validation.** `pnpm check` with and without Postgres.

**Completion evidence.** The commits, the rates and the `pnpm check` output.

**Recorded evidence.** On 2026-12-30 in a cloud session on Linux x64. The five scenarios pass on SQLite and on Postgres 18.7. The report: `Staleness rate: 0 of 8 (0.000).`, `False invalidation rate: 0 of 5 (0.000).`, `Historical accuracy: 8 of 8 (1.000).` The model's answers were written by hand, so the scenarios show what memory does with an answer, not that a model gives it (Q-98).

Each scenario was seen to fail when its rule was broken by hand: terms corrected at once (refund terms); answers held for a person (wrong answer, release note); a change dated by when the text was read (release note, customer moves, refund terms); a customer at two accounts (customer moves); a purge that spreads to a fact with another source, and one that keeps the transcript (erasure); a caller that is not an approver (refund terms). A search for the domain's name, entity types and predicates finds nothing in `core`, `graph-rag`, `maintenance` or `storage`.

The epic's code review, by two agents on the standards and the specification, found one serious defect, older than the epic and exposed by its feedback route: the source that explained a change could make a labelled fact readable by every caller. Fixed with [ADR 0048](../../architecture/adr/0048-an-explanation-never-widens-who-reads-a-fact.md). Also fixed: `outdated` on a fact not yet true answered 400 and recorded the feedback; the purge command claimed that a text was in no table when another source still stated it; a server's statement time limit stopped the clearing; Article 17(2) was misreported; documents that still named the domain's correction policy alone. Not tested: old rows kept on Postgres by a replication slot or a standby. `pnpm check` with Postgres, its four parts run side by side: `Tests  2085 passed | 7 skipped (2092)`.

### FL-152: A real model reads invented support texts

| | |
|---|---|
| Status | Pending |
| Phase | 6 |
| Depends on | FL-150 |
| Requirements | REQ-34 |
| Components | `apps/mcp-server/evals` |

**Objective.** To know what the default model does with support texts, before anything relies on it.

**Background.** Q-98. The scenarios of FL-151 use answers written by hand. Two things rest on the model alone: that a customer is named by number and not by personal name, which a purge would leave (Q-84), and that one question asked in two ways gets one name, without which a new answer never meets the old one.

**Outcome.** A measurement on 20 invented texts, read five times by the default extraction model, and its last run recorded for replay.

**Scope.**
- 20 invented chats, e-mails, telephone transcripts, articles, release notes and policies, with the facts expected and the personal details that must appear in no fact.
- A scorer, a command that records, and a replay test.

**Non-goals.**
- Changing the domain, the prompt or the model. A finding becomes a proposal to the owner.
- Other models.

**Functional requirements.**
1. The texts and the facts expected are committed before a model reads them.
2. The report gives, for each run: facts found and unexpected; texts with a personal detail in the name of an entity, and elsewhere in a fact; questions named alike in every text that asks them.
3. The numbers are reported as measured, whatever they are.

**Technical requirements.**
- Each text goes through `remember`, as in the server.
- The key is set for the recording command only.

**Constraints.**
- [Testing rules](../../../.claude/rules/testing.md): evals are replayed from recordings, and a missing one fails the run.

**Acceptance criteria.**
- [ ] The five runs are reported, and Q-98 says what they show.
- [ ] The recordings hold no key and no real data, and `pnpm check` replays them.

**Validation.** The recording run, and `pnpm check` without a key.

**Completion evidence.** The commits, the report of each run, the tokens used and the `pnpm check` output.

**Progress.** The texts, the scorer and the command are on `main`. On 2026-12-30 the recording run was tried with the key in `OWNER_ANTHROPIC_API_KEY`, as in FL-025. The API refused it with 401, "invalid x-api-key", so no text was read, no token was used and nothing was measured. The item waits for a working key, which only the owner can give. Then, from `apps/mcp-server`, with `ANTHROPIC_API_KEY` set for this command only:

```sh
pnpm run record:support-texts
```

It makes 100 calls and prints the five reports. What remains after it: a replay test beside `extraction-replay.test.ts`, the answer to Q-98, and the evidence.
