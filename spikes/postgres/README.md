# Spike: the Postgres facts of EPIC-10

Throwaway checks for [EPIC-10](../../docs/roadmap/epics/EPIC-10.md). It is not the implementation.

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
