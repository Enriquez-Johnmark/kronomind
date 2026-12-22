# EPIC-18: Postgres recall within budget

| | |
|---|---|
| Status | Completed |
| Phases | 4 |
| Packages | `packages/storage`, `spikes/postgres` |
| Requirements | REQ-32, REQ-35 |

Terms in bold are defined in [`GLOSSARY.md`](../../../GLOSSARY.md). Where another document disagrees with [`INTERFACES.md`](../../architecture/INTERFACES.md), `INTERFACES.md` wins.

The follow-up of [EPIC-10](EPIC-10.md), planned with the owner in `grilling` round 1 on Q-93, on 2026-12-22. The owner accepted the author's five recommendations.

## Outcome

**Recall** on the Postgres store meets REQ-35's budgets, which hold for Postgres as for SQLite: within 150 ms at the 95th percentile on 10,000 facts and 500 ms on 100,000. On 2026-12-22 it took 815 ms at 100,000 facts ([`postgres.md`](../../research/technical/postgres.md), 4). It answers Q-93.

## Scope

- A spike that measures, three runs each, the speedups that keep exact results, and an approximate index only if those are not enough (FL-131).
- An ADR that records the choice (FL-132).
- The change in the Postgres store (FL-133).
- The benchmark, the retrieval eval and the timeline scenarios run again on Postgres (FL-134), and a review of the epic.

## Out of scope

- Sizes other than 10,000 and 100,000 facts.
- The SQLite store, which meets the budgets.
- Tuning the Postgres server itself, beyond what a query sets for its own transaction.

## Boundaries and constraints

- **Exact results first.** An approximate index is used only if the exact speedups miss the budget.
- **An approximate index is accepted only if** every contract case passes, the time filter included before the limit; the retrieval eval on Postgres is at least as good as SQLite's with the default settings; and the timeline scenarios give the same results.
- **`MemoryStore` does not change.**

## Dependencies

| Epic | Why |
|---|---|
| [EPIC-10](EPIC-10.md) | The Postgres store, its benchmark and its eval |

## Deliverables

- The spike's script and results, and ADR 0041.
- The Postgres vector lane as ADR 0041 decides.
- The figures of the benchmark, the eval and the scenarios on Postgres.

## Success criteria

- The benchmark on Postgres meets both recall budgets on the machine of the EPIC-10 runs.
- The conditions above hold for whatever the store does.

## Open decisions

None but the one the spike informs, which FL-132 records.

## Review

On 2026-12-22, after FL-134, the `code-review` skill reviewed everything since `79376b9` on two axes, standards and spec, each by an agent with a fresh context. Neither found a fault in the code: both lanes keep every filter before the limit, and the vector lane returns the same facts in the same order.

- **Fixed:**
  - `keyword.mjs` timed a simpler query than the store's and kept only the best of three runs. It now times the store's whole keyword query and reports every run; the figures fell from "541 against 54 ms" to "413 against 84 ms", and every document now gives the new ones. It also lost a dead query and gained a header and a run command;
  - the profile behind "370 to 147 ms" had no script and no recorded output; `profile-recall.ts` is now in the spike, with its output after the change, and the README says the earlier figures were copied by hand from its predecessor;
  - ADR 0041 said the ranking change alters only the order; with a limit it can also change which facts are kept, and it now says so;
  - ADR 0041 and FL-132 claimed the owner's acceptance in advance for the ranking change, which the grilling round did not foresee; it is now marked as the author's decision, held to the owner's three conditions, and the owner accepted it after review on 2026-12-22;
  - "none was twice as slow" was loose (two to three times); the pgvector README is cited with its address and access date; SCHEMA.md no longer says an HNSW index waits; EPIC-10 points to ADR 0041 for the ranking; the vector lane's comment cites ADR 0041.
- **Not pursued, with the reason:**
  - the two lanes share the shape "choose, then read"; two uses do not call for a helper;
  - the outer join of each lane has no namespace filter of its own, since it joins on the primary key of facts the inner query chose within the namespace;
  - FL-133 changed the keyword lane, against its non-goals; the profile showed that lane costing as much as the vector lane, and the change is recorded as a difference.
- **CI:** run 313 (`54caf49`) passed every job, and runs 312 and 314 failed only by macOS jobs cancelled with no runner found. Run 317 (`8e90793`), the first to finish with `45a6814`, passed every job on Linux and macOS, `check on Postgres` included, so the changed lanes passed the whole contract suite on Postgres in CI too.

## Work items

| ID | Title | Phase | Depends on | Status |
|---|---|---|---|---|
| FL-131 | Spike: exact speedups of the vector lane, and an approximate index if needed | 4 | None | Completed |
| FL-132 | ADR: how the Postgres vector lane meets the budget | 4 | FL-131 | Completed |
| FL-133 | The Postgres vector lane as decided | 4 | FL-132 | Completed |
| FL-134 | The benchmark, the eval and the scenarios on Postgres again | 4 | FL-133 | Completed |

### FL-131: Spike: exact speedups of the vector lane, and an approximate index if needed

| | |
|---|---|
| Status | Completed |
| Phase | 4 |
| Depends on | None |
| Requirements | REQ-35 |
| Components | `spikes/postgres` |

**Objective.** Find what makes the vector lane's query fast enough at 100,000 facts.

**Background.** Q-93; the pgvector 0.8.7 README, "Indexing", "Filtering", "Iterative Index Scans" and "Performance".

**Outcome.** Timings, three runs each, of the lane's query shape with each option.

**Scope.**
- Exact: cosine distance as now; inner product, since the vectors have length 1; parallel workers; half precision.
- Approximate, only if needed: HNSW with iterative scans, and how many of the exact nearest 50 it returns.

**Non-goals.**
- Any change to the store.

**Functional requirements.**
1. Each option is timed on the same 100,000 invented rows, with the lane's time filter and limit.

**Technical requirements.**
- The format of the other spikes.

**Constraints.**
- [`engineering-principles.md`](../../../.claude/rules/engineering-principles.md), "Accuracy".

**Acceptance criteria.**
- [x] The spike's README holds the results and what follows from them.

**Validation.** Review of the results.

**Completion evidence.** The commits and the spike's output.

**Recorded evidence.** On 2026-12-22 in a cloud session on Linux x64 (an Intel Xeon at 2.30 GHz, 4 cores) with Node.js 22.23.5, PostgreSQL 18.7 and pgvector 0.8.7. In `56ddc8f`. `recall.mjs` timed the lane's query shape on 100,000 invented rows, three runs of 30 questions each. The exact options stayed at a p95 of about 175 to 230 ms: inner product ranks as cosine does on all 30 questions but saves little; Postgres already used its two default workers, since with none it was two to three times as slow and four no faster; half precision saved little. HNSW with iterative scans answered in about 10 ms but returned 6 to 12% of the exact nearest 50 on random vectors. What differs from the work item as written: the spike's figures did not explain the benchmark's 815 ms, so a profile of the store's recall on the benchmark's own questions, with the real embedder, was added. It found both lanes computing every column of every sorted row, and the keyword lane's `ts_rank_cd` costing up to 413 ms where `ts_rank` took at most 84, with the store's whole query, three runs (`keyword.mjs`). A first version of `keyword.mjs` timed a simpler query and kept only the best run; the review had it time the store's query, report every run, and keep `profile-recall.ts` beside it. Choosing the facts first, with the contract suite passing, took the vector lane's median from 370 to 147 ms and the keyword lane's from 309 to 217.


### FL-132: ADR: how the Postgres vector lane meets the budget

| | |
|---|---|
| Status | Completed |
| Phase | 4 |
| Depends on | FL-131 |
| Requirements | REQ-35 |
| Components | `docs/architecture/` |

**Objective.** Record the choice the spike supports.

**Background.** FL-131; ADR 0039, 7, which left the scan without an index until a measurement asked for one.

**Outcome.** An accepted ADR 0041.

**Scope.**
- ADR 0041, listed in `DECISIONS.md`, and Q-93 closed.

**Non-goals.**
- Any code.

**Functional requirements.**
1. The ADR names the alternatives rejected, with their figures.

**Technical requirements.**
- The format of the other ADRs.

**Constraints.**
- [`domain-modeling`](../../../.claude/skills/domain-modeling/SKILL.md).

**Acceptance criteria.**
- [x] ADR 0041 is accepted by the owner.

**Validation.** Review by the owner.

**Completion evidence.** The commits.

**Recorded evidence.** On 2026-12-22 in a cloud session on Linux x64 (an Intel Xeon at 2.30 GHz, 4 cores) with Node.js 22.23.5, PostgreSQL 18.7 and pgvector 0.8.7. In `66fab43`. [ADR 0041](../../architecture/adr/0041-postgres-lanes-choose-their-facts-before-reading-them.md) records three decisions: each lane chooses its facts before reading them; the keyword lane ranks with `ts_rank`; the vector scan stays exact. The owner accepted in advance, in `grilling` round 1, exact speedups first and an approximate index only on three conditions, which covers points 1 and 3. Point 2, the ranking change, was not foreseen in that round: it was the author's decision, held to the same three conditions, and the owner accepted it after review on 2026-12-22. The alternatives rejected carry their figures: HNSW, inner product, more workers, half precision and the `english` configuration. ADR 0039 points to it for its point 7, and Q-93 is closed.


### FL-133: The Postgres vector lane as decided

| | |
|---|---|
| Status | Completed |
| Phase | 4 |
| Depends on | FL-132 |
| Requirements | REQ-32, REQ-35 |
| Components | `packages/storage` |

**Objective.** Change the vector lane as ADR 0041 decides.

**Background.** ADR 0041.

**Outcome.** A faster vector lane that passes the whole contract suite.

**Scope.**
- The lane's query, and a migration if the schema changes.

**Non-goals.**
- The other lanes.

**Functional requirements.**
1. The lane returns no fact outside the time filter and does not spend its limit on one.

**Technical requirements.**
- The contract suite and the Postgres adapter tests pass.

**Constraints.**
- [`data.md`](../../../.claude/rules/data.md).

**Acceptance criteria.**
- [x] The whole contract suite passes on Postgres, locally and in CI (run 317, see the review).
- [x] `pnpm check` passes.

**Validation.** The contract suite and `pnpm check`.

**Completion evidence.** The commits, the CI run and the `pnpm check` output.

**Recorded evidence.** On 2026-12-22 in a cloud session on Linux x64 (an Intel Xeon at 2.30 GHz, 4 cores) with Node.js 22.23.5, PostgreSQL 18.7 and pgvector 0.8.7. In `45a6814`. Both lanes now select the identifier, the order and the distance or rank in a materialized common table expression, with every filter and the limit, and read the full columns of those facts only; the keyword lane ranks with `ts_rank`. What differs from the work item as written: the keyword lane changed too, since the profile showed it costing as much as the vector lane; no migration was needed. The whole contract suite passes on Postgres, 185 cases with the count check, and the eleven scenarios give the same results as on SQLite. No test was broken by hand for this item: the change keeps the results, which the contract suite already checks, and makes them faster, which only the benchmark shows. `pnpm check` with a database: `Test Files  179 passed (179)`, `Tests  1919 passed (1919)`; without one: `Test Files  174 passed | 5 skipped (179)`, `Tests  1679 passed | 56 skipped (1735)`.


### FL-134: The benchmark, the eval and the scenarios on Postgres again

| | |
|---|---|
| Status | Completed |
| Phase | 4 |
| Depends on | FL-133 |
| Requirements | REQ-35 |
| Components | `apps/mcp-server/evals` |

**Objective.** Show the change meets the budgets without making recall worse.

**Background.** EPIC-18's constraints.

**Outcome.** The figures, recorded beside the earlier ones.

**Scope.**
- The benchmark, three runs; the retrieval eval; the timeline scenarios on Postgres.

**Non-goals.**
- Tuning beyond ADR 0041.

**Functional requirements.**
1. Both recall budgets are met on Postgres, and the eval and the scenarios hold.

**Technical requirements.**
- The runs are recorded with their date and machine.

**Constraints.**
- [`TESTING.md`](../../architecture/TESTING.md).

**Acceptance criteria.**
- [x] The figures are recorded and meet the success criteria.

**Validation.** The recorded runs.

**Completion evidence.** The commits and the outputs.

**Recorded evidence.** On 2026-12-22 in a cloud session on Linux x64 (an Intel Xeon at 2.30 GHz, 4 cores) with Node.js 22.23.5, PostgreSQL 18.7 and pgvector 0.8.7. Recorded in `72b5990`, in [`postgres.md`](../../research/technical/postgres.md), 4. The benchmark, three runs, recall p95 on Postgres: 65.6, 75.1 and 47.1 ms at 10,000 facts (budget 150), and 320.4, 304.6 and 291.2 ms at 100,000 (budget 500), all met, against 815.3 before; `record_fact` p95 at most 9.0 ms (budget 50). SQLite on the same runs: 307.5 to 356.1 ms at 100,000. A caller's recall at 100,000 facts took 514 to 566 ms, with no budget. The retrieval eval on Postgres with the default weights is unchanged, recall@1 0.825, recall@5 0.912, MRR@10 0.854, against SQLite's 0.825, 0.887 and 0.849; the keyword lane alone rose from 0.425 to 0.525 at recall@1. The eleven timeline scenarios give the same results on both stores.

