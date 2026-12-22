# EPIC-11: Approvals and organisations

| | |
|---|---|
| Status | Pending |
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

## Work items

| ID | Title | Phase | Depends on | Status |
|---|---|---|---|---|
| FL-135 | An approver caller in both stores | 5 | None | Pending |
| FL-136 | Only an approver decides, and never its own proposal | 5 | FL-135 | Pending |
| FL-137 | Routes that list merge proposals and decide proposals | 5 | FL-136 | Pending |
| FL-138 | A rejected merge is never merged by the duplicate job | 5 | None | Pending |
| FL-139 | Two invented organisations and a second clinician's approval through the API | 5 | FL-137, FL-138 | Pending |

### FL-135: An approver caller in both stores

| | |
|---|---|
| Status | Pending |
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
- [ ] The contract suite passes on all stores with the new case.
- [ ] A storage test of each store sees the update refused.
- [ ] `callers add <name> --approver` creates an approver.

**Validation.** `pnpm check`, with and without a database.

**Completion evidence.** The commits and the `pnpm check` output.

### FL-136: Only an approver decides, and never its own proposal

| | |
|---|---|
| Status | Pending |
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
- [ ] Tests of each operation for the three callers.
- [ ] Removing the check makes a test fail.

**Validation.** `pnpm check`.

**Completion evidence.** The commits and the `pnpm check` output.

### FL-137: Routes that list merge proposals and decide proposals

| | |
|---|---|
| Status | Pending |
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
- [ ] Each route has a test for success, 403, 404 and 409.

**Validation.** `pnpm check`.

**Completion evidence.** The commits and the `pnpm check` output.

### FL-138: A rejected merge is never merged by the duplicate job

| | |
|---|---|
| Status | Pending |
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
- [ ] The test fails without the change.

**Validation.** `pnpm check`.

**Completion evidence.** The commits and the `pnpm check` output.

### FL-139: Two invented organisations and a second clinician's approval through the API

| | |
|---|---|
| Status | Pending |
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
- [ ] The test passes on both stores, locally and in CI.

**Validation.** `pnpm check`, with and without a database, and CI.

**Completion evidence.** The commits, the `pnpm check` output and the CI run.
