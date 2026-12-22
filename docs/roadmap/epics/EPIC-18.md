# EPIC-18: Postgres recall within budget

| | |
|---|---|
| Status | Pending |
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

## Work items

| ID | Title | Phase | Depends on | Status |
|---|---|---|---|---|
| FL-131 | Spike: exact speedups of the vector lane, and an approximate index if needed | 4 | None | Pending |
| FL-132 | ADR: how the Postgres vector lane meets the budget | 4 | FL-131 | Pending |
| FL-133 | The Postgres vector lane as decided | 4 | FL-132 | Pending |
| FL-134 | The benchmark, the eval and the scenarios on Postgres again | 4 | FL-133 | Pending |

### FL-131: Spike: exact speedups of the vector lane, and an approximate index if needed

| | |
|---|---|
| Status | Pending |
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
- [ ] The spike's README holds the results and what follows from them.

**Validation.** Review of the results.

**Completion evidence.** The commits and the spike's output.

### FL-132: ADR: how the Postgres vector lane meets the budget

| | |
|---|---|
| Status | Pending |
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
- [ ] ADR 0041 is accepted by the owner.

**Validation.** Review by the owner.

**Completion evidence.** The commits.

### FL-133: The Postgres vector lane as decided

| | |
|---|---|
| Status | Pending |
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
- [ ] The whole contract suite passes on Postgres, locally and in CI.
- [ ] `pnpm check` passes.

**Validation.** The contract suite and `pnpm check`.

**Completion evidence.** The commits, the CI run and the `pnpm check` output.

### FL-134: The benchmark, the eval and the scenarios on Postgres again

| | |
|---|---|
| Status | Pending |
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
- [ ] The figures are recorded and meet the success criteria.

**Validation.** The recorded runs.

**Completion evidence.** The commits and the outputs.
