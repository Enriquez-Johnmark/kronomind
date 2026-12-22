# The Postgres store lives in packages/storage, on node-postgres, and is tested when a database is given

Status: accepted, by the owner on 2026-11-29, in advance: the owner accepted the author's recommendations in `grilling` round 1 of EPIC-10 before this record was written. It changes the plan of [EPIC-10](../../roadmap/epics/EPIC-10.md), which placed the Postgres store in a new package and moved the contract suite out of `packages/storage`. The facts behind it are in [`postgres.md`](../../research/technical/postgres.md) and [`spikes/postgres`](../../../spikes/postgres/README.md). Point 7 is refined by [ADR 0041](0041-postgres-lanes-choose-their-facts-before-reading-them.md): each lane chooses its facts before reading them, and the keyword lane ranks with `ts_rank`.

1. **The Postgres store is a second adapter inside `packages/storage`.** `openPostgresMemoryStore` sits beside `openSqliteMemoryStore` and returns a `MemoryStore`. The contract suite stays where it is and runs against both. `packages/storage` remains the only package that holds SQL.
2. **The driver is `pg` (node-postgres) 8.23.1, with one pool per store.** A commit takes one client from the pool and runs `BEGIN` to `COMMIT` on it. A read uses the pool. Every statement has a name, so that it is prepared once per connection.
3. **PostgreSQL 18 and pgvector 0.8.7 are the only versions supported**, and the only ones tested. The `vector` extension is not trusted, so a superuser creates it once, before the first migration. The migration only checks that it exists.
4. **The Postgres migrations start from a baseline.** No Postgres database exists yet, so `migrations-postgres/0019_baseline.sql` holds the schema that SQLite reaches with migrations 0001 to 0019. Every later schema change adds a file with the same number and name to both folders, as `SCHEMA.md` asks.
5. **A store works in one schema.** It is named when the store is opened, and is `public` if none is given. Each test opens a store in a new schema, so test files can run side by side on one database.
6. **The Postgres store is tested when a database is given.** `pnpm check` runs the contract suite and the Postgres adapter tests against the database in `KRONOMIND_TEST_POSTGRES_URL`. Without it, they are skipped, and the check prints that the Postgres store was not tested. In CI the Linux jobs set the variable, with the image `pgvector/pgvector:0.8.7-pg18` as a service container. The macOS jobs do not, because GitHub's macOS runners have no Docker.
7. **Each lane follows SQLite.** The vector lane is an exact scan with `<=>`, the time predicate in the same query, and no approximate index. The keyword lane uses the `simple` configuration, one phrase per term joined with OR, and `ts_rank_cd`. It keeps diacritics, where FTS5 removes them.
8. **Times are `timestamptz`.** A `Timestamp` is written as `$n::timestamptz` and read back with `to_char(... AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`, which gives the same text in any session time zone.

## Why

- **One package for SQL** keeps the data rule ("Keep SQL in `packages/storage`") and the contract suite where they are. A second package would need the suite to move into a place that imports a test framework.
- **`pg` writes SQL as text with parameters**, as the SQLite adapter does, and names a statement to prepare it once. Its documentation states how a transaction runs on one client. It has the most users of the drivers compared.
- **One supported version** is one version to test. The single-value rule does not need a feature of PostgreSQL 18, but nothing older is tested, so nothing older is promised.
- **A baseline** avoids writing nineteen migrations for a database that has never existed, while later numbers still line up.
- **A schema per store** isolates tests without a database per test, and without dropping tables between cases.
- **Skipping without a database** keeps `pnpm check` one command on a machine without Postgres. CI is where the Postgres store must pass.

## Alternatives rejected

- **A new package for the Postgres store, with the contract suite moved out.** It is what EPIC-10 planned. It splits the SQL between two packages and moves a test file for no rule.
- **Postgres.js (`postgres`).** It has no dependencies, but its tagged templates are a second way of writing SQL beside the SQLite adapter's.
- **`pnpm check` starting Postgres in Docker.** Every contributor would need Docker running, and the macOS runners have none.
- **Approximate vector search with HNSW.** pgvector filters after an approximate scan unless iterative scans are on, so the limit could be spent on facts outside the time filter. It waits for the benchmark.
- **Text columns for times, as in SQLite.** They sort as times only by their fixed width, and `timestamptz` is what the translation table in `SCHEMA.md` names.

## Consequences

- A machine without Postgres passes `pnpm check` without testing the Postgres store. CI's Linux jobs are the gate for it.
- Apps that use only SQLite install `pg` as well.
- `cafe` and `café` match in SQLite's keyword lane and not in Postgres's. The retrieval eval on Postgres says whether it matters.
- A deployment needs a superuser once, to create the `vector` extension.
