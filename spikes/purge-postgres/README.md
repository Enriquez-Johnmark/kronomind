# Spike: what a purge leaves in a PostgreSQL database

A throwaway check for [ADR 0047](../../docs/architecture/adr/0047-a-purge-on-postgres-rewrites-the-tables-it-touched.md) and [FL-148](../../docs/roadmap/epics/EPIC-20.md). It is not the implementation, and all its data is invented.

## Question

After a purge commits, in which files of the database is the purged text, and which commands remove it? What can a program learn when a command could not remove it?

`spikes/purge` answered the same for a SQLite file ([ADR 0012](../../docs/architecture/adr/0012-purge-is-the-one-exception.md)).

## How it works

The script makes a database of its own, `spike_purge`, applies the project's migrations `0019` and `0020` unchanged, and records invented rows that hold a marker word: short, long enough to be stored out of line, in a fact and its keyword index, and in a pending proposal. It then runs each step as an ordinary role that owns the database, and searches every file of the database and of the write-ahead log for the marker, as written and in lower case. A superuser does the searching, with `pg_read_binary_file`. At the end it drops the database and its roles.

## How to run

From this folder, with a PostgreSQL 18 server that has the `vector` extension, and a superuser's account:

```sh
npm ci
KRONOMIND_TEST_POSTGRES_URL=postgres://127.0.0.1:5432/postgres node spike.mjs
```

The user and the password come from `PGUSER` and `PGPASSWORD`.

## Result

On 2026-12-30 in a cloud session on Linux x64, with PostgreSQL 18.7, pgvector 0.8.7, Node 22 and pg 8.23.1:

| After | The marker is in |
|---|---|
| The purge commits | `source` and its out-of-line table, `fact`, the keyword index `fact_statement_tsv`, `proposed_change`, `pg_statistic`, the write-ahead log |
| `VACUUM` of each table | `fact`, `fact_statement_tsv`, `pg_statistic`, the write-ahead log |
| `VACUUM (FULL)` of each table | `pg_statistic`, the write-ahead log |
| `ANALYZE` of each table | `pg_statistic`, the write-ahead log |
| `VACUUM (FULL) pg_statistic`, by the database's owner | The write-ahead log |
| Three switches of the write-ahead log, each with a checkpoint | The write-ahead log |

- **A plain `VACUUM` is not enough.** It marks the space of an old row for reuse and leaves its bytes. The out-of-line table was cleared in this run because it emptied whole pages; that is not something to rely on.
- **An open snapshot keeps old rows, and `VACUUM (FULL)` succeeds all the same.** With another connection in a `REPEATABLE READ` transaction, the marker was still in `source`. Once that transaction ended, the same command removed it.
- **A program can tell.** `VACUUM (FULL, VERBOSE)` sends a notice from the routine `copy_table_data` whose detail starts `1 dead row versions cannot be removed yet.`, and `0` once the transaction had ended.
- **A table it may not vacuum is skipped with a warning**, code `01000`, "permission denied to vacuum "pg_statistic", skipping it", and no error.
- **A table another transaction has read is locked.** With `lock_timeout` set, the command fails with `55P03`; without it, it would wait for as long as the other transaction lasts.
- **A vector is never in the statistics.** The script shows none for one vector. In a separate check the same day, a table of 500 vectors of 384 dimensions, analysed, held no value of the vector column. In that check `ANALYZE` of the emptied table left its older statistics in place, so `ANALYZE` forgets a value only in a table that still has rows. A purge deletes rows from `fact_embedding` alone, whose other columns hold identifiers.
