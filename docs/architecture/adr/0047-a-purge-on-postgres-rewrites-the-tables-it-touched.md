# A purge on Postgres rewrites the tables it touched

Status: accepted, by the owner on 2026-12-30, after review. The author wrote it while building EPIC-20. The owner had agreed, in `grilling` round 3 of [EPIC-12](../../roadmap/epics/EPIC-12.md), that the purge command learns Postgres and that the API gets no purge route. Built as FL-149 in [EPIC-20](../../roadmap/epics/EPIC-20.md).

The purge itself is the same on every store ([ADR 0012](0012-purge-is-the-one-exception.md)): one commit that replaces the text with a marker. On Postgres, the old text is still in the database's files after that commit. The purge command therefore clears it, in a second step.

1. **The step is `VACUUM (FULL)` of the four tables a purge touches** (`source`, `fact`, `proposed_change`, `fact_embedding`; since [ADR 0049](0049-an-entity-can-be-purged-by-name.md) also `entity`), then `ANALYZE` of each, then `VACUUM (FULL) pg_statistic`. It runs outside a transaction, on a connection of its own.
2. **It says whether it finished.** It did not when
   - another transaction still keeps old rows after 5 seconds of waiting. A read that began just before is enough to keep them, so the step tries again for that long,
   - a table stayed locked for 30 seconds, or
   - the role may not vacuum a table, as when it does not own the database.

   The command then says which, says what to do, and exits with 1. The purge stands. Running the same purge again changes no row and runs the step again.
3. **On success it names what it cannot reach**, the list below.

## Why

- **A plain `VACUUM` leaves the text.** In the [spike](../../../spikes/purge-postgres/README.md) on PostgreSQL 18.7 the bytes were still in `fact` and in its keyword index. The documentation promises only that `VACUUM` "removes dead row versions in tables and indexes and marks the space available for future reuse"; `VACUUM (FULL)` writes "a complete new version of the table file with no dead space" ([routine vacuuming](https://www.postgresql.org/docs/18/routine-vacuuming.html), read 2026-12-30).
- **The planner's statistics keep sample values.** `pg_statistic` held the purged text until `ANALYZE` replaced its row and the catalog itself was rewritten.
- **Silence would be a false promise.** `VACUUM (FULL)` succeeds while an open snapshot keeps the old rows, and skips a table it may not vacuum with only a warning. The step reads the notices of `VERBOSE` to know.

## What a purge on Postgres does not remove

- **The write-ahead log.** The text was still there after three segment switches with checkpoints. Old segments are "recycled or removed" ([WAL configuration](https://www.postgresql.org/docs/18/wal-configuration.html), read 2026-12-30), and a recycled one keeps its bytes until it is overwritten. No client command overwrites them.
- **Archived write-ahead log, standbys, backups and copies** of the database. Each has its own life.
- **The server's log**, when the server is set to log statements: by default their parameters are then logged in full ([logging](https://www.postgresql.org/docs/18/runtime-config-logging.html), read 2026-12-30).
- **Earlier versions kept by the file system or the storage device.**
- **Entity names** (ADR 0012, question 7; Q-84), unless the entity itself is purged ([ADR 0049](0049-an-entity-can-be-purged-by-name.md)), **what was sent to the LLM provider**, and **audit entries and identifiers**, as on SQLite.

Whoever runs the server must deal with the first four. Whether what remains is acceptable for a person's request to erase is a question for a professional (Q-64).

## Alternatives rejected

- **A plain `VACUUM`.** No lock and no copy, and it leaves the text.
- **Overwriting the row before the purge.** An update in Postgres writes a new row version and leaves the old one, so it overwrites nothing.
- **Encrypting each source with its own key and destroying the key.** It would reach the write-ahead log and backups too. It needs key storage, and the keyword index and the vectors would still be made from the clear text. Nothing needs it yet.
- **A purge route in the API.** An irreversible operation stays with a person at the server, who can also see to the backups.

## Consequences

- **The API waits while it runs.** `VACUUM (FULL)` takes an `ACCESS EXCLUSIVE` lock on each table in turn, and needs free disk space for a second copy of the largest. For a rare operation this is accepted. How long it takes on a large memory was not measured.
- **The role should own its database**, which it needs for `pg_statistic`. A role that owns only its schema gets an unfinished report naming that table.
- **The tests search the database's files**, so the role of the Postgres tests must be a superuser, as CI's already is.
