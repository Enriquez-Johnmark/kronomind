# A change names the caller it was made for, once per change set

Status: accepted, by the owner on 2026-11-29, in advance: the owner accepted the author's recommendations in `grilling` round 1 of EPIC-17 before this record was written. It answers Q-91 and builds on [ADR 0030](0030-a-caller-proves-who-they-are-with-a-hashed-bearer-token.md), which decides what a caller is, and [ADR 0035](0035-a-read-is-answered-only-once-it-is-recorded.md), which puts the caller in the dependencies.

1. **A change set names its caller.** `ChangeSet.callerId` is the identifier of the caller the operation ran for, or null when there is none. Every operation in core sets it from `OperationDeps.caller`, the same value a read takes its access labels and its read record from. It is null for the MCP server over stdio, for the commands a person runs and for maintenance jobs, which have no caller.
2. **The caller is stored once per change set**, not on every audit entry. A new table, `change_set_caller`, holds the operation identifier the change set's audit entries share, its namespace and the caller's identifier. The commit writes it in the same transaction as the entries, only when there is a caller. It is never updated or deleted.
3. **The commit refuses a caller of another namespace** with `not_found`, as it refuses any row it cannot find. It does not check whether the caller is revoked. The API's token check refuses a revoked caller before any operation runs, and a revocation that lands during a request is a race that a read shares too.
4. **Every audit entry is read with its change set's caller.** `AuditEntry.callerId` is that identifier, or null. Both stores return it, and the contract suite checks them.
5. **Fact history shows who made each change.** Each item of `changes` gains `caller_id`, the identifier and never the name, over the API and over MCP. Any caller who may read a fact sees it: in a clinical record, who entered or changed an entry is part of the entry. A person turns an identifier into a name with `callers list`.
6. **The trigger does not change.** A caller's write over the API keeps the trigger `agent`. The trigger says what kind of thing caused a change, and the caller says which one.

## Why

- **HIPAA's audit controls ask that activity be recorded and can be examined**, writes as well as reads ([`healthcare-rules.md`](../../research/industries/healthcare-rules.md), H2). Before this record, the audit log said what changed but not who changed it, and only the read log's timing hinted at the writer.
- **One value for reads and writes.** The caller that a read records is the one a write names, so they cannot disagree.
- **Once per change set** keeps a change of twenty entries from repeating one identifier twenty times, and matches the operation identifier the entries already share.
- **An identifier, not a name**, because the audit log holds identifiers and codes, never free text, and a caller's name is free text.

## Alternatives rejected

- **A `caller_id` column on every audit entry.** It is simpler to read but repeats one value on every entry of a change set. The owner chose once per change set.
- **A new trigger value for a caller.** The trigger is a closed list of kinds of cause. A caller is a particular one, and the API's writes are still an agent's.
- **The caller's name in fact history.** It is free text, and a person can read it with `callers list`.
- **Refusing a change by a revoked caller in the commit.** It closes a race that reads leave open too, for a check on every commit.

## Consequences

- Changes made before migration 0019 have no caller, and their entries read as null.
- A purge does not reach `change_set_caller`, which holds no text.
- Each commit made for a caller costs one more insert.
- The healthcare scenario can tell which invented clinician recorded or annotated a fact from its history alone.
