# The Postgres lanes choose their facts before reading them, the keyword lane ranks with ts_rank, and the vector scan stays exact

Status: accepted, by the owner on 2026-12-22, in advance, for its points 1 and 3: in `grilling` round 1 on Q-93 the owner accepted exact speedups first, and an approximate index only on three conditions. Point 2, the keyword lane's ranking, was the author's decision, held to those same three conditions; the owner accepted it after review on 2026-12-22. This record decides what the spike of FL-131 supports. It refines [ADR 0039](0039-the-postgres-store-lives-in-packages-storage.md), 7, and answers Q-93.

1. **Each lane first chooses its facts, then reads them.** The vector lane and the keyword lane each select, in a materialized common table expression, only the identifier, the order and the distance or rank of the facts that pass the namespace, the time predicate, the archive filter and the access predicate, up to the limit. Only then do they read the full columns of those facts, the confidence at the known-at date included. The results are the same; Postgres no longer computes every column of every row it sorts.
2. **The keyword lane ranks with `ts_rank`,** in place of `ts_rank_cd`. Which facts match does not change, but their order does, and so, when more facts match than the lane's limit, can which of them it keeps.
3. **The vector scan stays exact,** with cosine distance and no index.

## Why

- **The query, not the distance, was most of the cost.** A profile of the benchmark's questions at 100,000 facts gave the vector lane 370 ms and the keyword lane 309 ms as medians; choosing the facts first took them to 147 ms and 217 ms, with the whole contract suite passing, and with `ts_rank` too, to 137 ms and 48 ms ([`spikes/postgres`](../../../spikes/postgres/README.md), "Recall at 100,000 facts").
- **`ts_rank_cd` was the keyword lane's remaining cost.** When common words match 35,000 to 45,000 of the 100,000 facts, the store's keyword query took up to 413 ms with it and at most 84 ms with `ts_rank`, in three runs.
- **The retrieval eval holds.** With the default lane weights, Postgres with `ts_rank` gives recall@1 0.825, recall@5 0.912 and MRR@10 0.854, as with `ts_rank_cd`, against 0.825, 0.887 and 0.849 on SQLite. The keyword lane alone improves from 0.425 to 0.525 at recall@1. The eleven timeline scenarios give the same results as on SQLite.
- **The budgets are met.** The benchmark's recall at 100,000 facts went from a p95 of 815 ms to 320 ms in its first run after the change (FL-134 records all three).
- **Exact results stay exact,** as the owner preferred: nothing here is approximate.

## Alternatives rejected

- **An HNSW index with iterative scans.** It answered in about 10 ms, but on random vectors it returned only 6 to 12% of the exact nearest 50, its results would differ from SQLite's, and one index shared by every namespace affects each one's recall (https://github.com/pgvector/pgvector/blob/v0.8.7/README.md, "Multitenancy", read on 2026-12-22). It is not needed to meet the budget.
- **Inner product in place of cosine distance.** The vectors have length 1, so it ranks the same, but it saved little: a p95 of about 190 to 230 ms against 195 to 220.
- **More parallel workers.** Postgres already scans with its default two: with none, the scan was two to three times as slow, and four were no faster on a machine of four cores.
- **Half-precision vectors.** They saved little and change the distances.
- **The `english` text search configuration,** to drop common words. It would also stem words and change what matches, against the spike of EPIC-10 that chose `simple` to match FTS5.

## Consequences

- A caller's recall at 100,000 facts took a p95 of 514 ms in the first run, since the access predicate is checked for every candidate row before the limit. No budget is set for it.
- If a namespace grows far beyond 100,000 facts, the exact scan grows with it; an approximate index is then the next measure, under the same three conditions.
