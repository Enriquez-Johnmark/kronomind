# EPIC-11: Approvals and organisations

| | |
|---|---|
| Status | Completed |
| Phases | 5 |
| Packages | `packages/core`, `packages/storage`, `packages/graph-rag`, `packages/maintenance`, `apps/api`, `apps/mcp-server` |
| Requirements | REQ-33, REQ-34 |

Terms in bold are defined in [`GLOSSARY.md`](../../../GLOSSARY.md). Where another document disagrees with [`INTERFACES.md`](../../architecture/INTERFACES.md), `INTERFACES.md` wins.

Planned with the owner in `grilling` round 1 of EPIC-11, on 2026-12-22: the owner accepted the author's six recommendations, among them splitting the epic. The documents of the first plan are now [EPIC-19](EPIC-19.md). The design is [ADR 0042](../../architecture/adr/0042-an-approver-who-did-not-propose-decides-over-the-api.md).

## Outcome

A person who knows the records decides proposals without the server's command line: an **approver** approves or rejects a proposed change to a fact, or a merge proposal, through the HTTP API, and never a proposal of their own. A person's rejection of a merge stands against the duplicate job under any correction policy. Two organisations on one deployment, one namespace each, cannot reach each other's memory through any route.

## Scope

- An approver caller in both stores, set with `callers add <name> --approver` (FL-135).
- The decision operations refuse a caller that is not an approver, or that proposed (FL-136).
- Routes to list merge proposals and to approve and reject both kinds (FL-137).
- A rejected merge is never merged by the duplicate job (FL-138).
- Two invented organisations and a second clinician's approval through the API, on both stores (FL-139), and a review of the epic.
- A fact's history shows the proposals over it, so it names who proposed and who decided (FL-140), added at the owner's request after the review.

## Out of scope

- Documents, the Python worker and the document domain: [EPIC-19](EPIC-19.md).
- A person's correction of a fact under `automatic` against a later agent: Q-94.
- Row-level security in Postgres (ADR 0042, 6).
- Roles beyond approver, signatures on approvals: [EPIC-12](EPIC-12.md).
- A user interface.

## Boundaries and constraints

- **An approval is not a second way to write.** The routes call the decision operations of core that the command calls.
- **The rule is in core.** The decision operations check the caller, so no route or command can skip it.
- **Nothing is read across namespaces** ([ADR 0011](../../architecture/adr/0011-namespace-on-every-row.md)): a caller's token works only in its own namespace (ADR 0033).
- **Both stores**, through the one contract suite.
- **Invented data only.** Kronomind is not ready for patient data.

## Success criteria

- An approver approves a proposal that another caller's request made, and the fact history names both callers.
- A caller that is not an approver, and the approver whose own request made a proposal, are each answered 403, and the proposal stays pending.
- A merge proposal is listed, approved and rejected through the API.
- A pair whose merge proposal was rejected is not merged when the policy is `automatic`.
- A caller of one organisation gets 401 on every route of the other's namespace, as for an unknown token.
- `pnpm check` passes with and without a Postgres database, and in CI.

## Open decisions

| Decision | What is known |
|---|---|
| Which person runs a command | A decision or a purge through the API names its caller ([ADR 0038](../../architecture/adr/0038-a-change-names-the-caller-it-was-made-for.md)); one run with a command on the server has the trigger `person` and no caller, so its audit entries say `person` and not which person |

## Review

On 2026-12-22, after FL-139, the `code-review` skill reviewed everything since `c662dd3` on two axes, standards and spec, each by an agent with a fresh context. The spec review found no path by which a caller skips a check: the checks run in core before any read or commit, merge proposals are made only with no caller, and the API's token check covers every route under `/n/:namespace/`.

- **Fixed:**
  - the fact history did not name the proposer (FL-139, functional requirement 2). The owner asked for it, and FL-140 added it;
  - a decided proposal whose stored fact the caller may not read was answered `already_exists`, which tells that it exists, where ADR 0042, 8 says `not_found`. A test showed it, and the stored fact is now read from the proposal's `proposal.recorded` audit entry and checked for the caller (`fd407fc`);
  - the four decision operations each repeated two checks; `requireDecider` now makes both. The check that a caller may read every fact of a merge moved out of `readPendingMergeProposal` into `requireReadableMergeEntities`, so a function named as a read holds no rule (`f186e8e`);
  - several route tests checked two behaviours at once, and some routes had no 403, 404 or 409 test; each decision route now has one test for each (`174b541`);
  - the `callers list` test passed for a caller that is not an approver too, since `not an approver` contains `approver`; it now reads the field exactly;
  - the entity output of the merge list is typed from `Entity`, and the test's comment no longer says the duplicate job made the merge proposal;
  - ADR 0042 now records four limits (`eda589a`): a decided proposal is `not_found` to a caller that may not read its fact; two entities with more than 10,000 facts are refused, not checked in part; the readability check of a merge runs before the commit, so a fact recorded between the two is merged unchecked; and under `automatic` the job may merge a pair whose proposal is still pending, which a person then can only reject.
- **Not pursued, with the reason:**
  - the merge check filters facts with `canReadFact` in core rather than asking the store, since the store's access filter answers which facts may be read, not whether any may not; the cap of 10,000 has no test, since a test would record 10,001 facts;
  - listing merge proposals has the read kind `list_proposals`, as ADR 0042, 7 decides;
  - contract case I8 sits before I7, which changes nothing.
- **CI:** run 328 (`9cdc839`) passed every job on Linux and macOS, `check on Postgres` included. Runs 319 to 323 failed only by the macOS job on Node 26, cancelled with no runner found; every other job of them passed. Runs 324 to 327 were still queued when 328 finished. Run 329 (`41681eb`), with FL-140, passed every job that got a runner, `check on Postgres` and `check (macos-26, Node 22)` included; `clean install (macos-26)` and `check (macos-26, Node 26)` were cancelled after waiting 15 minutes, with no runner assigned and no step run.

## Work items

| ID | Title | Phase | Depends on | Status |
|---|---|---|---|---|
| FL-135 | An approver caller in both stores | 5 | None | Completed |
| FL-136 | Only an approver decides, and never its own proposal | 5 | FL-135 | Completed |
| FL-137 | Routes that list merge proposals and decide proposals | 5 | FL-136 | Completed |
| FL-138 | A rejected merge is never merged by the duplicate job | 5 | None | Completed |
| FL-139 | Two invented organisations and a second clinician's approval through the API | 5 | FL-137, FL-138 | Completed |
| FL-140 | A fact's history shows the proposals over it | 5 | FL-136 | Completed |

### FL-135: An approver caller in both stores

| | |
|---|---|
| Status | Completed |
| Phase | 5 |
| Depends on | None |
| Requirements | REQ-34 |
| Components | `packages/core`, `packages/storage`, `apps/mcp-server` |

**Objective.** A caller records whether it may approve.

**Background.** ADR 0042, 1; ADR 0030.

**Outcome.** `Caller.canApprove`, stored in both stores, set by `callers add <name> --approver` and shown by `callers list`.

**Scope.**
- `canApprove: boolean` on `CallerSchema`.
- Migration 0020 in both stores: `caller.can_approve`, false for every existing caller, and the trigger that lets a caller change only by its revocation covers it.
- The `callers` command: `--approver` on `add`, and the mark in `list`.

**Non-goals.**
- Changing the mark after a caller is created.

**Functional requirements.**
1. A caller created with `canApprove: true` reads back with it, by `listCallers` and by `findCallerByTokenDigest`.
2. An update of `can_approve` is refused by the database.

**Technical requirements.**
- A contract case, so both stores are held to it.

**Constraints.**
- Migrations are never edited after release ([`data.md`](../../../.claude/rules/data.md)).

**Acceptance criteria.**
- [x] The contract suite passes on all stores with the new case.
- [x] A storage test of each store sees the update refused.
- [x] `callers add <name> --approver` creates an approver.

**Validation.** `pnpm check`, with and without a database.

**Completion evidence.** The commits and the `pnpm check` output.

**Recorded evidence.** On 2026-12-22 in a cloud session on Linux x64 with Node.js 22.23.5, PostgreSQL 18.7 and pgvector 0.8.7. In `417869c`, `3eb5d22` and `065fa2f`. Migration 0020 of each store adds `caller.can_approve`, false by default, and rebuilds the trigger that lets a caller row change only by revocation so that the mark cannot change either. Contract case I8 reads the mark back on all three stores. `caller-approver-migration.test.ts` sees SQLite refuse the update, and the Postgres trigger test refuses `UPDATE caller SET can_approve = true`. `callers add <name> --approver` creates an approver, and `callers list` prints `approver` or `not an approver`; the review found that the listing test passed for either, so it now reads the field exactly, and it fails when the mark is printed wrong. `pnpm check` with a database: `Tests  1928 passed (1928)`; without one: `Tests  1686 passed | 57 skipped`.

### FL-136: Only an approver decides, and never its own proposal

| | |
|---|---|
| Status | Completed |
| Phase | 5 |
| Depends on | FL-135 |
| Requirements | REQ-33, REQ-34 |
| Components | `packages/core` |

**Objective.** The four decision operations refuse a caller that may not decide.

**Background.** ADR 0042, 3; ADR 0038.

**Outcome.** A new error code `forbidden`, answered by `approveProposedChange`, `rejectProposedChange`, `approveEntityMergeProposal` and `rejectEntityMergeProposal` when the caller is not an approver, or when the caller is the one whose request recorded the proposal.

**Scope.**
- The error code `forbidden`, and its translation wherever codes are translated.
- The check, shared by the four operations, before any change.

**Non-goals.**
- The command, which runs with no caller and decides as before.

**Functional requirements.**
1. With no caller, a decision is made as before.
2. A caller that is not an approver is refused with `forbidden`.
3. An approver whose caller identifier is on the audit entry that recorded the proposal is refused with `forbidden`.
4. A refused decision leaves the proposal pending.

**Technical requirements.**
- The proposing caller is read from the audit entries of the proposal, not stored again.

**Constraints.**
- `forbidden` is added only because a caller acts on it differently ([`result.ts`](../../../packages/core/src/result.ts)).

**Acceptance criteria.**
- [x] Tests of each operation for the three callers.
- [x] Removing the check makes a test fail.

**Validation.** `pnpm check`.

**Completion evidence.** The commits and the `pnpm check` output.

**Recorded evidence.** On 2026-12-22 in a cloud session on Linux x64 with Node.js 22.23.5, PostgreSQL 18.7 and pgvector 0.8.7. In `74f7576`, `4addcff`, `5735990` and `48a50d3`, and after the review in `fd407fc` and `f186e8e`. `requireDecider` in `decide-proposal-inputs.ts` runs first in all four decision operations: a trigger other than `person` is `invalid_input`; for a caller, one that is not an approver, or one named on the proposal's `proposal.recorded` audit entry, is `forbidden`; with no caller, as from the command, nothing more is checked. `decide-proposal-caller.test.ts` runs each of the four operations for a caller that is not an approver, the proposer, another approver and no caller. Each check was broken by hand once and its tests failed. What differs from the work item as written: ADR 0042 gained point 8, found while writing the routes, so that a caller decides only over facts it may read. A proposed change it cannot see is `not_found`, pending or, after the review, decided; a merge whose facts it may not all read is `forbidden`. `forbidden` is a new error code, answered 403. `pnpm check` without a database: `Tests  1702 passed`.

### FL-137: Routes that list merge proposals and decide proposals

| | |
|---|---|
| Status | Completed |
| Phase | 5 |
| Depends on | FL-136 |
| Requirements | REQ-33 |
| Components | `packages/graph-rag`, `apps/api` |

**Objective.** An approver decides over the API.

**Background.** ADR 0042, 2, 3 and 7; ADR 0037.

**Outcome.** `GET /n/:namespace/merge-proposals`, and `POST` on `/n/:namespace/proposals/:id/approve`, `/proposals/:id/reject`, `/merge-proposals/:id/approve` and `/merge-proposals/:id/reject`.

**Scope.**
- Use cases in `graph-rag` that the routes call, with the trigger `person` and the caller of the request.
- `forbidden` answered 403.
- Listing merge proposals recorded as a read of the kind `list_proposals`.

**Non-goals.**
- Listing decided proposals.

**Functional requirements.**
1. The list of merge proposals gives each pending one with its two entities' names and types.
2. An approval answers with what was changed; a rejection with the proposal.
3. `not_found` for a proposal of another namespace or none; `already_exists` for one decided.

**Technical requirements.**
- The routes' tests in `create-api.test.ts`.

**Constraints.**
- No SQL in `apps/` ([architecture rules](../../../.claude/rules/architecture.md)).

**Acceptance criteria.**
- [x] Each route has a test for success, 403, 404 and 409.

**Validation.** `pnpm check`.

**Completion evidence.** The commits and the `pnpm check` output.

**Recorded evidence.** On 2026-12-22 in a cloud session on Linux x64 with Node.js 22.23.5, PostgreSQL 18.7 and pgvector 0.8.7. In `739d049`, `fecdc9b`, `14f838a` and `7525ed1`, and after the review in `174b541`. The five routes answer as the work item says, and `apps/api/README.md` lists them. `listPendingMergeProposals` in `graph-rag` gives each pending merge proposal with its two entities and records a read of the kind `list_proposals`. What differs from the work item as written: the four decision routes call the core operations directly, as the epic's boundary says and as the command does, since a use case in `graph-rag` would only pass them on; only the list needed one. The `proposals` command now uses the same list. The tests are in `decide-proposals.test.ts`, not `create-api.test.ts`, beside the other route tests of one feature. The review found 403, 404 and 409 missing on some routes; each of the four decision routes now has one test for each. `pnpm check` without a database: `Tests  1718 passed | 57 skipped`.

### FL-138: A rejected merge is never merged by the duplicate job

| | |
|---|---|
| Status | Completed |
| Phase | 5 |
| Depends on | None |
| Requirements | REQ-33 |
| Components | `packages/maintenance` |

**Objective.** A person's rejection of a merge stands under any correction policy.

**Background.** ADR 0042, 4; ADR 0037.

**Outcome.** Under `automatic`, the duplicate job does not merge a pair whose merge proposal was rejected.

**Scope.**
- The job's candidate pairs leave out a rejected pair under any policy.

**Non-goals.**
- Facts under `automatic` (Q-94).

**Functional requirements.**
1. A pair rejected under `human_approval`, then examined under `automatic`, is not merged.
2. A pending proposal's pair under `automatic` is merged as before.

**Technical requirements.**
- A test of the job.

**Constraints.**
- None beyond the epic's.

**Acceptance criteria.**
- [x] The test fails without the change.

**Validation.** `pnpm check`.

**Completion evidence.** The commits and the `pnpm check` output.

**Recorded evidence.** On 2026-12-22 in a cloud session on Linux x64 with Node.js 22.23.5, PostgreSQL 18.7 and pgvector 0.8.7. In `fe54799`. The job already never merged an undone pair, and under `human_approval` never proposed a pair twice; the gap was a rejected pair under `automatic`. `listCandidatePairs` now leaves out undone merges and rejected merge proposals under any policy. Of the two new tests in `find-duplicate-entities.test.ts`, the rejected pair's failed before the change; a pending pair is still merged under `automatic`. `pnpm check` passed.

### FL-139: Two invented organisations and a second clinician's approval through the API

| | |
|---|---|
| Status | Completed |
| Phase | 5 |
| Depends on | FL-137, FL-138 |
| Requirements | REQ-33, REQ-34 |
| Components | `apps/api` |

**Objective.** Show the epic's outcome end to end, on invented data, on both stores.

**Background.** ADR 0042, 5; FL-110 and FL-118.

**Outcome.** A test of the API on the healthcare domain under `human_approval`: two organisations, one namespace each; in one, a clinician's request makes a proposal, the clinician and a caller that is not an approver are refused, and a second clinician approves.

**Scope.**
- The test, on SQLite and, with a database, on Postgres.
- A merge proposal decided through the API in the same test.

**Non-goals.**
- Any real patient data.

**Functional requirements.**
1. Every route, called with the token of a caller of the other organisation, answers 401.
2. After the approval, the fact history names the proposing and the approving callers.

**Technical requirements.**
- Invented data, labelled so.

**Constraints.**
- Kronomind is not ready for patient data; nothing in the test may read as a claim of compliance.

**Acceptance criteria.**
- [x] The test passes on both stores, locally and in CI.

**Validation.** `pnpm check`, with and without a database, and CI.

**Completion evidence.** The commits, the `pnpm check` output and the CI run.

**Recorded evidence.** On 2026-12-22 in a cloud session on Linux x64 with Node.js 22.23.5, PostgreSQL 18.7 and pgvector 0.8.7. In `6aeb6ec`, and after the review in `174b541`. `two-organisations.test.ts` runs on SQLite and, with a database, on Postgres. Two invented clinics share one store and one app, one namespace each. Every route of clinic A answers 401 to an approver of clinic B: recall, recording facts, fact history, annotations, the two lists and the four decisions. In clinic A, the first clinician's import marks an invented allergy entered in error, which under `human_approval` waits as a proposal; the clerk, who is not an approver, and the first clinician are each answered 403, and the second clinician approves. A merge of the invented patient's two references is listed to the clerk and approved by the second clinician. Making the approve route drop its caller made two tests fail. What differs from the work item as written: no route makes a proposal, so the test makes it by an import run for the first clinician, and the merge proposal with `proposeEntityMerge`, as the duplicate job does. Functional requirement 2 was met only in part at first: the fact history named the approver and not the proposer, since a proposal's audit entries were not part of a fact's history. The owner asked for both after the review, which FL-140 added; the test now reads `c-first` on `proposal.recorded` and `c-second` on `fact.invalidated` and `proposal.approved` in the fact's history. CI run 328 (`9cdc839`), the first to finish with `6aeb6ec`, passed every job on Linux and macOS, `check on Postgres` included. `pnpm check` with a database, after the review: `Test Files  184 passed (184)`, `Tests  1984 passed (1984)`; without one: `Test Files  179 passed | 5 skipped (184)`, `Tests  1735 passed | 57 skipped (1792)`.

### FL-140: A fact's history shows the proposals over it

| | |
|---|---|
| Status | Completed |
| Phase | 5 |
| Depends on | FL-136 |
| Requirements | REQ-33 |
| Components | `packages/core`, `packages/storage`, `packages/graph-rag` |

**Objective.** A fact's history names the caller a proposal was made for and the approver who decided it.

**Background.** ADR 0042, 9; ADR 0038. The review of the epic found that FL-139's functional requirement 2 could not be met, since a proposal's audit entries target the proposal, not the fact; the owner asked for it on 2026-12-22.

**Outcome.** Each fact of a history carries the audit entries of every proposal over it, pending and decided, beside its own, in the order committed.

**Scope.**
- `MemoryStore.listProposalsOfFact`, in all three stores, with a contract case.
- `getFactHistory` reads the audit entries of those proposals.

**Non-goals.**
- Merge proposals, which target entities, not a fact.
- An index for the read: proposals come only from corrections under `human_approval`, and are few.

**Functional requirements.**
1. An approved proposal shows `proposal.recorded` with the proposer and `proposal.approved` with the approver.
2. A rejected proposal stays in the history of the fact it would have changed.
3. A proposal's entry has the explanation of its source only when the reader may read that source.

**Technical requirements.**
- Contract case P10.

**Constraints.**
- None beyond the epic's.

**Acceptance criteria.**
- [x] The contract suite passes on all stores with the new case.
- [x] The history tests fail without the change.

**Validation.** `pnpm check`, with and without a database.

**Completion evidence.** The commits and the `pnpm check` output.

**Recorded evidence.** On 2026-12-22 in a cloud session on Linux x64 with Node.js 22.23.5, PostgreSQL 18.7 and pgvector 0.8.7. In `f1e5027`, `52952bf` and `d3b5112`. Contract case P10 passes on the in-memory, SQLite and Postgres stores, and failed when the in-memory store's filter on the fact was removed by hand. Three new tests of `getFactHistory` (an approved proposal naming both callers, a rejected one, a pending one's explanation) failed before the change. The approval writes `fact.invalidated` before `proposal.approved`, and the history keeps the commit's order; the first test expected the other order and was corrected, not the code. The two-organisations test now checks both clinicians in the fact history, and its separate test of the proposal's own audit entries was dropped as a repeat. The count of the contract group 'time, reads, commit and refusals' is now 133. `pnpm check` with a database: `Test Files  184 passed (184)`, `Tests  1990 passed (1990)`; without one, after the repeat was dropped: `Test Files  179 passed | 5 skipped (184)`, `Tests  1739 passed | 57 skipped (1796)`.
