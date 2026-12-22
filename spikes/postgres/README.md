# Spike: the Postgres facts of EPIC-10

Throwaway checks for [EPIC-10](../../docs/roadmap/epics/EPIC-10.md) (`spike.mjs`) and [EPIC-18](../../docs/roadmap/epics/EPIC-18.md) (`recall.mjs`, `keyword.mjs`). They are not the implementation.

## Question

Before the Postgres store is written, do the facts its design relies on hold on PostgreSQL 18 with pgvector 0.8? A `Timestamp` round trip through `timestamptz`; whether the single-value rule could be a partial constraint (Q-67); a per-namespace lock that serialises commits; a keyword lane close to FTS5's; and an exact cosine distance.

## How to run

From this folder, with a database the spike may write to. Every table it makes is temporary.

```sh
npm ci
```

```sh
PGUSER=kronomind PGPASSWORD=... KRONOMIND_TEST_POSTGRES_URL=postgres://127.0.0.1:5433/db node spike.mjs
```

The user and the password are read from libpq's variables `PGUSER` and `PGPASSWORD`, as node-postgres does (https://node-postgres.com/features/connecting, read 2026-11-29), so the address holds none. The role must be allowed to run `CREATE EXTENSION vector` and `CREATE EXTENSION btree_gist`, or both must exist already.

## Results

Linux x64 (Ubuntu 24.04), Node.js v22.23.5, 2026-11-29. PostgreSQL 18.7 and pgvector 0.8.7, installed from the PostgreSQL apt repository (`apt.postgresql.org`, packages `postgresql-18` 18.7-1.pgdg24.04+5 and `postgresql-18-pgvector` 0.8.7-2.pgdg24.04+1), following https://www.postgresql.org/download/linux/ubuntu/ (read 2026-11-29). `pg` 8.23.1.

```
PASS  P1: the server is PostgreSQL 18 and pgvector is 0.8  (server_version_num 180007, vector 0.8.7)
INFO  P2: the vector extension is not marked trusted
PASS  P3: a timestamp reads back as the same fixed-width text, whatever the session time zone  (1970-01-01T00:00:00.001Z, 2026-06-01T00:00:00.000Z, 2026-11-29T23:59:59.999Z)
INFO  P4: a partial UNIQUE ... WITHOUT OVERLAPS constraint is refused: syntax error at or near "WHERE"
INFO  P4: a partial EXCLUDE USING gist constraint is accepted
PASS  P5: a lock on one namespace waits for the commit that holds it, and a lock on another does not  (same 401 ms, other 1 ms)
PASS  P6: a term matches case-insensitively, and more occurrences rank higher  (f4, f1)
PASS  P6: a hyphenated term matches as a phrase  (f2)
PASS  P6: terms are joined with OR
PASS  P6: characters that are tsquery syntax are only text  (matched 0)
INFO  P6: 'cafe' matches 'café': false (FTS5's default tokeniser removes diacritics)
PASS  P7: the cosine distance of [0.6,0.8,0] from [1,0,0] is 0.4  (0.3999999761581421)
INFO  P7: comparing vectors of different sizes is refused: different vector dimensions 2 and 3
ALL CHECKS PASS
```

What follows from it:

- **P2:** a role that is not a superuser cannot create the `vector` extension. A deployment creates it once, as a superuser, before the first migration; the migration only checks for it.
- **P3:** text in the `Timestamp` format casts to `timestamptz` with `$1::timestamptz`, and `to_char(at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')` gives it back unchanged, whatever the session time zone.
- **P4 (Q-67):** a `UNIQUE ... WITHOUT OVERLAPS` constraint cannot be partial in PostgreSQL 18. An exclusion constraint can, but it would not see entity merges, which the single-value rule also covers. The rule stays a query inside the commit.
- **P5:** `pg_advisory_xact_lock(hashtextextended(namespace, 0))` makes a second commit on the same namespace wait until the first ends, and leaves other namespaces alone. Two namespaces can share a hash; they then take turns, which is slower, never wrong.
- **P6:** with the `simple` configuration, one `phraseto_tsquery` per term, joined with `|`, and empty phrases left out, the lane matches as the FTS5 query does: any term, a hyphenated term as a phrase, case folded, and no character read as syntax. It does not remove diacritics, as FTS5's default tokeniser does. Ranking uses `ts_rank_cd`, not BM25.
- **P7:** `<=>` is the cosine distance, in single precision, as `vec_distance_cosine` is. A `vector` column without a size takes vectors of any size, and comparing two sizes is an error, so the store refuses a vector whose size differs before it queries, as SQLite does.

## Recall at 100,000 facts (EPIC-18, FL-131)

### Question

On 2026-12-22 the benchmark measured recall on Postgres at a p95 of 815 ms at 100,000 facts, against REQ-35's 500 ms (Q-93). What makes it fast enough, keeping exact results if possible?

### How to run

`recall.mjs` builds 100,000 invented rows of the vector lane's tables in a schema of its own, with random vectors of length 1 and one fact in ten no longer believed, times the lane's query shape with each option over 30 questions, three runs each, and drops the schema:

```sh
PGUSER=kronomind PGPASSWORD=... KRONOMIND_TEST_POSTGRES_URL=postgres://127.0.0.1:5433/db node recall.mjs
```

`keyword.mjs` times the keyword lane's ranking on a schema that the benchmark's own generator loaded through the store, named as its argument, with the benchmark's five questions, best of three each.

### Results

Same machine and versions as above, 2026-12-22. `recall.mjs`, in milliseconds, three runs:

```
exact cosine, tie broken by seq (the store today)          p50 194.2 p95 206.9 | p50 181.0 p95 195.3 | p50 196.6 p95 220.7
exact cosine, no workers                                   p50 431.4 p95 620.6 | p50 342.0 p95 468.8 | p50 339.8 p95 473.2
exact cosine, 4 workers                                    p50 184.1 p95 197.6 | p50 180.1 p95 196.1 | p50 167.0 p95 175.9
exact inner product, tie broken by seq                     p50 173.9 p95 203.2 | p50 175.7 p95 187.8 | p50 174.5 p95 228.9
exact inner product, 4 workers                             p50 182.5 p95 216.1 | p50 197.5 p95 203.7 | p50 189.2 p95 204.4
exact inner product on halfvec, tie broken by seq          p50 139.3 p95 187.8 | p50 168.9 p95 176.5 | p50 167.8 p95 212.5
Inner product ranks as cosine does, on all 30 questions: true
HNSW index built in 139.6 s.
HNSW plan uses the index: true
HNSW, iterative strict_order, ef_search 40                 p50 12.5 p95 28.9 | p50 11.1 p95 27.3 | p50 10.2 p95 24.3
  of the exact nearest 50: 5.8%; every answer has 50: true
HNSW, iterative strict_order, ef_search 100                p50 9.7 p95 10.9 | p50 10.5 p95 14.3 | p50 11.3 p95 13.6
  of the exact nearest 50: 11.6%; every answer has 50: true
HNSW, iterative relaxed_order, ef_search 100               p50 11.3 p95 13.7 | p50 9.8 p95 12.0 | p50 10.3 p95 12.9
  of the exact nearest 50: 11.6%; every answer has 50: true
```

A profile of the store's recall on the benchmark's own five questions, with the real embedder and statistics gathered, gave as medians: the vector lane 370 ms, the keyword lane 309 ms (up to 567), the graph lane 44 ms, the embedding 11 ms. Both lanes also computed every column of every row they sorted, the per-row confidence subquery included, before keeping their 50. Choosing the 50 first and reading their columns after, with no change to the results (the contract suite passed), gave 147 ms and 217 ms (up to 440).

`keyword.mjs`, best of three, in milliseconds, for the five questions; three of them match 35,000 to 45,000 of the 100,000 facts:

```
rank_cd    8 352 541 86 255
rank       7 39 54 23 37
```

What follows from it:

- **The lane's query, not the distance, was most of the cost:** choosing the facts before reading their columns took the vector lane from 370 to 147 ms with the same results.
- **`ts_rank_cd` is the keyword lane's cost** when common words match most facts; `ts_rank` is about ten times faster there. It ranks differently, so the retrieval eval decides (FL-134).
- **No exact option gains much more:** inner product ranks as cosine does but saves little; Postgres already scans with its default two workers, since none is twice as slow and four no faster on 4 cores; half precision saves little and changes distances.
- **HNSW is fast but, on random vectors, returns only 6 to 12% of the exact nearest 50.** Random vectors are its worst case, so this says little about real embeddings; but it is not needed, and its results would differ from SQLite's.
