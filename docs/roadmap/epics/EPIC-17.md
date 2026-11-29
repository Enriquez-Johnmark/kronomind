# EPIC-17: The caller of a change

| | |
|---|---|
| Status | Completed |
| Phases | 4 |
| Packages | `@kronomind/core`, `@kronomind/storage`, `@kronomind/graph-rag`, `@kronomind/transport-json`, `apps/api` |
| Requirements | REQ-34 |

Terms in bold are defined in [`GLOSSARY.md`](../../../GLOSSARY.md). Where another document disagrees with [`INTERFACES.md`](../../architecture/INTERFACES.md), `INTERFACES.md` wins.

The fifth stage of the healthcare proof, after [EPIC-16](EPIC-16.md), planned with the owner in `grilling` round 1 on 2026-11-29. The owner accepted the author's four recommendations in advance. **Nothing here makes Kronomind ready for patient data**; tests use invented data only ([ADR 0026](../../architecture/adr/0026-healthcare-proof-before-phase-4.md)).

## Outcome

Every change made for a **caller** names that caller, so the audit log says who changed memory as well as what changed, as HIPAA's audit controls ask of writes ([`healthcare-rules.md`](../../research/industries/healthcare-rules.md), H2). It answers Q-91.

## Scope

- ADR 0038 (FL-119).
- The caller in the **change set** and in both stores, once per change set (FL-120).
- Every operation naming its caller, and fact history showing it (FL-121), and a review of the epic.

## Out of scope

- Postgres: [EPIC-10](EPIC-10.md).
- Changing the trigger of a caller's writes, which stays `agent` (ADR 0038, 6).
- A command that lists the audit log; fact history shows it.

## Boundaries and constraints

- **Writes go through one door** ([`architecture.md`](../../../.claude/rules/architecture.md)): the caller travels in the change set, and only the commit stores it.
- **Schema changes are new migrations**, in both stores, with the contract suite extended ([`data.md`](../../../.claude/rules/data.md)).
- **The audit log holds identifiers and codes, never free text**: the caller's identifier, never its name.

## Dependencies

| Epic | Why |
|---|---|
| [EPIC-15](EPIC-15.md) | Callers, and `OperationDeps.caller` |
| [EPIC-16](EPIC-16.md) | Annotations and merge proposals, whose changes also name their caller |

## Deliverables

- ADR 0038.
- Migration 0019, `change_set_caller`, with the contract cases.
- `ChangeSet.callerId`, `AuditEntry.callerId`, and `caller_id` in fact history.

## Success criteria

- In both stores, an audit entry of a change made for a caller names that caller, and one made with no caller names none.
- Over the API, the history of a fact that two invented clinicians changed names each of them on their own changes.

## Open decisions

None. The owner decided the design on 2026-11-29 (FL-119).

## Review

On 2026-11-29, after FL-121, the `code-review` skill reviewed everything since `850f7a3` on two axes, standards and spec, each by an agent with a fresh context. The owner had accepted the author's recommendations in advance.

- **Fixed** (`7284d7c`, `0bd4710`, `42dc014`):
  - the commit's check of a caller read its namespace and compared it in code, against "every query filters on `namespace`"; the query now filters on it;
  - contract case O2 checked only the audit entries of a refused change set; it now checks that the fact is unchanged too;
  - no single fact's history showed two clinicians, as the success criteria ask; the API test now has one caller request an amendment and the other deny it;
  - no test showed that a correction names its caller, or that MCP names none; one test of `invalidateFact` and one of the MCP history tool now do;
  - one test checked both triggers; there is now one per trigger;
  - the API's README said the caller is stored once per change; it is once per change set;
  - the count comment of the contract suite listed some groups only; it now says what it counts.
- **Not pursued, with the reason:**
  - `deps.caller?.id ?? null` is written in each operation, as `readAccessOf` is called in each read; a helper would hide a one-line expression;
  - the purge command, the archiving job and the duplicate job each write `{ ...deps, caller: null }` with a comment, which says at the call that they have no caller;
  - the caller's identifier stays a string, as in `Caller` and `ReadRecord`;
  - the three change-set builders take `callerId` beside `operationId` and `occurredAt`; bundling them is a change to every builder for no rule;
  - `change_set_caller` is keyed by the operation identifier alone, which is unique in the whole database, and its join also names the namespace, so that no join crosses namespaces;
  - a revision over the API is not tested, because the API has no route that revises a fact; the correction test covers the shared path;
  - the first FL-120 commit spans several packages, because the change set's type forces it; history is not rewritten.
- **CI:** runs 292 to 295, on the work items, and run 296, on `42dc014` with the review's fixes, passed every job on Linux and macOS with Node 22 and 26. `pnpm check` in the session: 173 test files and 1,674 tests passed.

## Work items

| ID | Title | Phase | Depends on | Status |
|---|---|---|---|---|
| FL-119 | ADR: a change names the caller it was made for | 4 | None | Completed |
| FL-120 | The caller of a change set in both stores | 4 | FL-119 | Completed |
| FL-121 | Every operation names its caller, and fact history shows it | 4 | FL-120 | Completed |

### FL-119: ADR: a change names the caller it was made for

| | |
|---|---|
| Status | Completed |
| Phase | 4 |
| Depends on | None |
| Requirements | REQ-34 |
| Components | `docs/architecture/` |

**Objective.** Decide whether and how a change names the caller it was made for.

**Background.** Q-91, found while planning EPIC-16.

**Outcome.** An accepted ADR 0038.

**Scope.**
- ADR 0038, listed in `DECISIONS.md`, and Q-91 marked decided.

**Non-goals.**
- Any code.

**Functional requirements.**
1. The ADR names the alternatives rejected.

**Technical requirements.**
- The format of the other ADRs.

**Constraints.**
- [`domain-modeling`](../../../.claude/skills/domain-modeling/SKILL.md).

**Acceptance criteria.**
- [x] ADR 0038 is accepted by the owner.

**Validation.** Review by the owner.

**Completion evidence.** The commits.

**Recorded evidence.** Settled by the owner on 2026-11-29 in `grilling` round 1, by accepting the author's four recommendations: EPIC-17 is the caller of a change; it is stored once per change set; changes with no caller name none; Postgres follows. The author then took the remaining choices in advance, and [ADR 0038](../../architecture/adr/0038-a-change-names-the-caller-it-was-made-for.md) records them for the owner's review: the table `change_set_caller`; `not_found` for a caller of another namespace; no check of revocation in the commit; `caller_id`, never the name, in fact history, seen by whoever may read the fact; the trigger unchanged. The glossary already said that every change of a caller is attributed to it.

### FL-120: The caller of a change set in both stores

| | |
|---|---|
| Status | Completed |
| Phase | 4 |
| Depends on | FL-119 |
| Requirements | REQ-34 |
| Components | `@kronomind/core`, `@kronomind/storage` |

**Objective.** Store the caller of a change set once, and read it with every audit entry of it.

**Background.** ADR 0038, 1 to 4.

**Outcome.** `ChangeSet.callerId` and `AuditEntry.callerId`, in the in-memory store and in SQLite.

**Scope.**
- `ChangeSet.callerId`, required and nullable; every operation sets it to null until FL-121.
- Migration `0019_add_change_set_caller.sql`: the table, its triggers, and the Postgres note.
- The commit writes the row when there is a caller and refuses a caller of another namespace with `not_found`.
- `listAuditEntries` returns `callerId` on every entry.

**Non-goals.**
- Setting the caller from the dependencies: FL-121.

**Functional requirements.**
1. Every audit entry of a change set made for a caller names that caller; one made with no caller names none.
2. A change set whose caller is not in its namespace writes nothing and fails with `not_found`.
3. A row of `change_set_caller` is never updated or deleted.

**Technical requirements.**
- The contract suite covers requirements 1 and 2 on both stores.
- An adapter test covers the triggers.

**Constraints.**
- [`data.md`](../../../.claude/rules/data.md).

**Acceptance criteria.**
- [x] The contract cases pass on both stores.
- [x] `pnpm check` passes.

**Validation.** The contract suite and `pnpm check`.

**Completion evidence.** The commits and the `pnpm check` output.

**Recorded evidence.** Done on 2026-11-29 in a cloud session on Linux x64 with Node.js 22, test-first with the `tdd` skill, in `ef36d21` and `372f06f`. The seams, chosen in advance under the owner's "yes to all": the contract suite, and one adapter test for the triggers. Contract cases O1 and O2 failed first on both stores, with `invalid_input`, because the change set schema did not know `callerId`. They pass now, and the registered count is 131. Four rules were broken by hand, one at a time, and each made a test fail: the namespace check in SQLite (O2), the insert of the row (O1), the update trigger (the migration test) and the caller on the in-memory store's entries (O1). What differs from the work item as written: the in-memory store keeps the caller on each entry it holds, since only its interface is shared; `INTERFACES.md` and its parity copy gain both fields; the operations set `callerId` to null, as planned. Not run: CI, which has not started since run 287 (EPIC-16's review). `pnpm check`: format and lint clean, with one existing info in `change-sequence-generator.ts`; types clean; `Test Files  173 passed (173)`, `Tests  1669 passed (1669)`.

### FL-121: Every operation names its caller, and fact history shows it

| | |
|---|---|
| Status | Completed |
| Phase | 4 |
| Depends on | FL-120 |
| Requirements | REQ-34 |
| Components | `@kronomind/core`, `@kronomind/graph-rag`, `@kronomind/transport-json`, `apps/api` |

**Objective.** Make every change made over the API name its caller, and show it in fact history.

**Background.** ADR 0038, 1 and 5.

**Outcome.** A clinician's recording, revision and annotation of a fact are each attributed to them in the fact's history.

**Scope.**
- Every operation in core sets `callerId` from `deps.caller`.
- `caller_id` in each change of fact history, in `transport-json`, `MCP-TOOLS.md` and the API's README.
- An API test on both stores with two invented clinicians.

**Non-goals.**
- A caller's name in any output.

**Functional requirements.**
1. A change made over the API names the caller whose token the request carried.
2. A change made over MCP, by a command or by maintenance names no caller.

**Technical requirements.**
- Invented data only, as ADR 0026 requires.

**Constraints.**
- [ADR 0026](../../architecture/adr/0026-healthcare-proof-before-phase-4.md).

**Acceptance criteria.**
- [x] The API test passes on both stores.
- [x] `pnpm check` passes.

**Validation.** The API test and `pnpm check`.

**Completion evidence.** The commits and the `pnpm check` output.

**Recorded evidence.** Done on 2026-11-29 in a cloud session on Linux x64 with Node.js 22, test-first with the `tdd` skill, in `ac7c70d` and `5e0bfb7`. The seam, chosen in advance: the HTTP API. A third test in `apps/api/src/disputed-fact.test.ts`, on both stores, failed first because no change in a history had `caller_id`. It passes now: a request to amend, made over the API by one invented caller, and a fact recorded by another, each name their caller, and the import a person ran names none. Two rules were broken by hand, one at a time, and each made the test fail: the caller of an annotation, and the caller of a recording. What differs from the work item as written: the three pure change-set builders take `callerId` with their other parts; the purge command, the archiving job and the duplicate job pass `caller: null` in their dependencies, with a comment, because they have no caller and their dependency types never held one; the API's README gains a section on who changed a fact. Not run: CI, which has not started since run 287. `pnpm check`: format and lint clean, with the existing info; types clean; `Test Files  173 passed (173)`, `Tests  1671 passed (1671)`.
