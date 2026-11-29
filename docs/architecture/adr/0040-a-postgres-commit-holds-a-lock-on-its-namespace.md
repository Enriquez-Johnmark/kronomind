# A Postgres commit holds a lock on its namespace while it checks the single-value rule

Status: accepted, by the owner on 2026-11-29, in advance: the owner accepted the author's recommendation in `grilling` round 1 of EPIC-10 (Q3) before this record was written. It decides how the Postgres store of [ADR 0039](0039-the-postgres-store-lives-in-packages-storage.md) keeps the rule that [ADR 0009](0009-one-commit-writes-everything.md) and `SCHEMA.md` give every store.

1. **A commit takes a transaction-scoped advisory lock on its namespace first**, with `pg_advisory_xact_lock(hashtextextended(namespace, 0))`, right after `BEGIN`. The lock is released when the transaction ends, whether it commits or rolls back.
2. **The single-value rule is the same query as in SQLite**, run inside the transaction after the change set is applied. So are the other checks a commit makes, such as a pair proposed for a merge once, and the caller of the change set.
3. **The isolation level is Postgres's default, read committed.** The lock is what keeps two commits on one namespace from reading before each other's writes.
4. **A duplicate identifier is refused by the primary key**, and the store answers `already_exists`, as it does when it finds one itself. Identifiers are unique in the whole database, not per namespace.

## Why

- **Two connections can both check and then both write.** SQLite prevents this with `BEGIN IMMEDIATE`, which takes the write lock before the first read. Postgres has no such form, and the lock gives the same order per namespace. The spike showed a second lock on one namespace waiting for the first commit, and one on another namespace not waiting ([`spikes/postgres`](../../../spikes/postgres/README.md), P5).
- **Every rule a commit checks is about one namespace**, since no row may link two. Locking the namespace is enough, and other namespaces keep committing side by side.
- **The same query in both stores** keeps the rule in one shape, which the contract suite checks on both.

## Alternatives rejected

- **A partial exclusion constraint.** PostgreSQL 18 accepts one, but it would not see entity merges, which the rule also covers, and a `UNIQUE ... WITHOUT OVERLAPS` constraint cannot be partial (Q-67).
- **Serializable isolation with retries.** It would need a retry loop for serialization failures in every commit, where a lock makes the second commit wait instead.
- **`LOCK TABLE`.** It would stop every namespace while one commits.

## Consequences

- Two namespaces whose names share a 64-bit hash take turns. That is slower, never wrong.
- A long commit holds up other commits on its namespace, as in SQLite.
- Reads do not take the lock. A read sees what was committed before it started, as in SQLite's WAL mode.
