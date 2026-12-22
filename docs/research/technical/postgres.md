# Postgres for the second store

Research for [EPIC-10](../../roadmap/epics/EPIC-10.md), done on 2026-11-29 in a cloud session. Each finding is labelled **confirmed** (primary source, or run in [`spikes/postgres`](../../../spikes/postgres/README.md)), **likely** or **unverified**. It adds to "What would differ in Postgres with pgvector" in [`sqlite.md`](sqlite.md).

## 1. Versions

- **PostgreSQL 18.7 and pgvector 0.8.7 are the current releases offered by the PostgreSQL apt repository for Ubuntu 24.04.** **Confirmed** with `apt-cache policy` against `apt.postgresql.org`, packages `postgresql-18` 18.7-1.pgdg24.04+5 and `postgresql-18-pgvector` 0.8.7-2.pgdg24.04+1, installed by following https://www.postgresql.org/download/linux/ubuntu/ (read 2026-11-29). The repository's signing key has the fingerprint the page gives, `B97B0AFCAA1A47F044F244A07FCC7D46ACCC4CF8`.
- **The official pgvector image has the tag `0.8.7-pg18`, published on 2026-11-12.** **Confirmed** from Docker Hub's tag list, `https://hub.docker.com/v2/repositories/pgvector/pgvector/tags?name=pg18` (read 2026-11-29). Older tags of 0.8 on PostgreSQL 18 go back to `0.8.1-pg18`, published on 2026-02-13.
- **The `vector` extension is not marked trusted**, so only a superuser can create it. **Confirmed** in the spike, P2.

## 2. The driver

| | `pg` (node-postgres) | `postgres` (Postgres.js) |
|---|---|---|
| Latest version, and when | 8.23.1, 2026-09-30 | 4.1.1, 2026-11-11 |
| Dependencies | `pg-pool`, `pg-protocol`, `pg-types`, `pg-connection-string`, `pgpass`, `pg-cloudflare` | none |
| Types | `@types/pg` 8.23.1, 2026-08-17 | its own |
| Licence | MIT | Unlicense |
| How SQL is written | text with `$1` parameters; a query given a `name` is prepared once per connection | tagged templates |

**Confirmed** from the npm registry, `https://registry.npmjs.org/<name>` (read 2026-11-29).

- **node-postgres runs a transaction on one client taken from a pool**, with `BEGIN`, `COMMIT` and `ROLLBACK` sent as queries, and warns not to use `pool.query` for one. **Confirmed**: https://node-postgres.com/features/transactions (read 2026-11-29).
- **A pool is the usual way to use it**: a new connection costs a handshake of "20-30 milliseconds", and a server accepts a limited number of clients. **Confirmed**: https://node-postgres.com/features/pooling (read 2026-11-29).
- **Parameters are sent apart from the text** and substituted by the server. **Confirmed**: https://node-postgres.com/features/queries (read 2026-11-29).
- `pg` is written in JavaScript; its native binding is optional. **Likely**, from its dependency list, which names no native module.

The choice is recorded in [ADR 0039](../../architecture/adr/0039-the-postgres-store-lives-in-packages-storage.md).

## 3. What the spike showed

Every item is **confirmed** in [`spikes/postgres`](../../../spikes/postgres/README.md) on PostgreSQL 18.7 and pgvector 0.8.7.

- A `Timestamp` cast to `timestamptz` reads back unchanged with `to_char(at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`, whatever the session time zone (P3).
- A `UNIQUE ... WITHOUT OVERLAPS` constraint cannot be partial: `WHERE` is a syntax error. A partial exclusion constraint is accepted (P4). This answers Q-67.
- `pg_advisory_xact_lock(hashtextextended(namespace, 0))` makes a second transaction on the same namespace wait for the first to end, and not one on another namespace (P5).
- The `simple` text search configuration, with one `phraseto_tsquery` per term joined by `|`, matches as the FTS5 query of `buildKeywordQuery` does, except that it keeps diacritics: `cafe` does not match `café` (P6).
- `<=>` gives the cosine distance in single precision, and comparing vectors of two sizes is an error (P7).

## 4. Measured on Postgres (FL-130)

Run on 2026-12-22 in a cloud session: Linux x64, an Intel Xeon at 2.30 GHz with 4 cores, Node.js v22.23.5, PostgreSQL 18.7 and pgvector 0.8.7 on the same machine. **Confirmed** for that machine only.

**The retrieval eval** (`pnpm eval:retrieval`, with and without `--postgres`, the real local embedder), all 40 questions:

| Settings | Store | recall@1 | recall@5 | MRR@10 |
|---|---|---|---|---|
| vector lane only | SQLite | 0.800 | 0.900 | 0.840 |
| vector lane only | Postgres | 0.800 | 0.900 | 0.840 |
| keyword lane only | SQLite | 0.500 | 0.650 | 0.575 |
| keyword lane only | Postgres | 0.425 | 0.563 | 0.491 |
| vector 1, keyword 0.5, graph 0, k 1 (the default) | SQLite | 0.825 | 0.887 | 0.849 |
| vector 1, keyword 0.5, graph 0, k 1 (the default) | Postgres | 0.825 | 0.912 | 0.854 |

The vector lane gives the same figures on both stores. The keyword lane alone is weaker on Postgres, as `ts_rank_cd` and the `simple` configuration differ from BM25 and FTS5's tokeniser. With the default lane weights, Postgres is as good or better on every measure, so the weights of FL-057 hold and stay as they are (Q-69).

**The benchmark** is in [EPIC-10](../../roadmap/epics/EPIC-10.md), FL-130. A first run measured recall right after loading the synthetic facts, before Postgres had gathered statistics on the new tables. That run gave recall at 10,000 facts a p95 of 219.6 ms. On the same kind of load, single recalls timed one by one took 130 to 190 ms, and the plan of the graph lane's query assumed one row where there were 7,000; with `ANALYZE` run, the same recalls took about 50 ms. A database in use has statistics from autovacuum, so the benchmark runs `ANALYZE` on its schema after the load. Measured so, with the real embedder, in milliseconds:

| Measure | SQLite | Postgres | Budget |
|---|---|---|---|
| recall, 10,000 facts, p95 | 56.4 | 123.6 | 150 |
| recall, 100,000 facts, p95 | 383.0 | 815.3 | 500 |
| recall for a caller with an access label, 100,000 facts, p95 | 420.9 | 820.7 | none |
| record_fact excluding embedding, 100,000 facts, p95 | 2.3 | 6.3 | 50 |

Postgres misses the recall budget at 100,000 facts. A profile of single recalls there, with a stand-in embedder that answers at once, took about 290 ms each, of which about 250 ms was the vector lane's exact scan and under 20 ms the other two lanes. The benchmark's own 815 ms also holds the real model's embedding of each question and five different questions, and was not split by lane, so that the scan is most of its time is **likely**, not shown. ADR 0039 left the scan without an index until a measurement asked for one; whether to add one was Q-93.

**After EPIC-18** ([ADR 0041](../../architecture/adr/0041-postgres-lanes-choose-their-facts-before-reading-them.md)): each lane chooses its facts before reading their columns, and the keyword lane ranks with `ts_rank`. The benchmark, three runs on the same machine, p95 in milliseconds:

| Measure | Run 1 | Run 2 | Run 3 | Budget |
|---|---|---|---|---|
| recall, 10,000 facts, on Postgres | 65.6 | 75.1 | 47.1 | 150 |
| recall, 100,000 facts, on Postgres | 320.4 | 304.6 | 291.2 | 500 |
| recall for a caller with an access label, 100,000 facts, on Postgres | 513.9 | 559.2 | 565.6 | none |
| record_fact excluding embedding, 100,000 facts, on Postgres | 6.4 | 9.0 | 8.9 | 50 |
| recall, 100,000 facts, on SQLite, same runs | 307.5 | 322.1 | 356.1 | 500 |

Every budget is met in every run, with the scan still exact. The retrieval eval with the default weights is unchanged on Postgres: recall@1 0.825, recall@5 0.912, MRR@10 0.854; the keyword lane alone rose to 0.525, 0.588 and 0.564.

## 5. Not verified

- How either lane performs on a database much larger than 100,000 facts, or on a server across a network.
- Behaviour on PostgreSQL 17 or older, or on pgvector older than 0.8.7. None is supported.
