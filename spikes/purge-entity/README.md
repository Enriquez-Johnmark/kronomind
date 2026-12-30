# Spike: can the name of an entity be erased?

A throwaway check for [ADR 0049](../../docs/architecture/adr/0049-an-entity-can-be-purged-by-name.md) and [FL-153](../../docs/roadmap/epics/EPIC-21.md). It is not the implementation, and all its data is invented.

## Question

A purge leaves entity names ([ADR 0012](../../docs/architecture/adr/0012-purge-is-the-one-exception.md), question 7; Q-84). If an entity's name may be replaced once by a marker, is the old name gone from the files of a SQLite and of a PostgreSQL database? Can the database refuse every other change to an entity?

## How it works

The script builds one database of each kind from the project's migrations `0001` to `0020`, unchanged, plus a draft: `draft-sqlite.sql` or `draft-postgres.sql`. It records two invented people in one note, purges the note and the fact about the first, then the first person, and searches the files for the name after each step, as written and in lower case. The Postgres write-ahead log is left out: `spikes/purge-postgres` showed that it keeps old text and that no client command clears it.

## How to run

From this folder, with a PostgreSQL 18 server that has the `vector` extension, and a superuser's account in `PGUSER` and `PGPASSWORD`:

```sh
npm ci
KRONOMIND_TEST_POSTGRES_URL=postgres://127.0.0.1:5432/postgres node spike.mjs
```

## Result

On 2026-12-30 in a cloud session on Linux x64, with SQLite 3.54.1, PostgreSQL 18.7, Node 22, better-sqlite3 13.1.1 and pg 8.23.1:

| After | SQLite | PostgreSQL |
|---|---|---|
| The note and its fact are purged and cleared, as the purge command does today | The file | `entity` and its unique index |
| The entity is purged | The file and its write-ahead log | `entity` and its unique index |
| Today's clearing runs again | Nowhere | `entity` and its unique index |
| The clearing covers the `entity` table too | Nowhere | Nowhere |

- **SQLite needs nothing new**, because `VACUUM` rewrites the whole file.
- **Postgres needs `entity` in the list of tables to rewrite.**
- **The database can hold the rule.** Both triggers refused renaming an entity, purging one that an unpurged fact still names, purging it twice, and deleting it. In PostgreSQL the trigger's `WHEN` cannot hold a subquery, so the condition is in a function.
- **The same name can be recorded again**, as a new entity, because the marker's `name_key` holds the entity's identifier and so stays unique.
