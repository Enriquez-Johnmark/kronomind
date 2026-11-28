# A caller's read is answered only once it is recorded, and the caller travels in the dependencies

Status: accepted on 2026-11-28. The owner accepted the author's recommendations for FL-109 in advance on that day, and this record holds them for the owner's review. It refines [ADR 0032](0032-every-read-by-a-caller-is-recorded-in-a-read-log.md), which decides that every read by a caller is recorded, and what a record holds.

1. **The caller travels in the dependencies.** `OperationDeps.caller` is the caller an operation runs for, or null for none, as [ADR 0030](0030-a-caller-proves-who-they-are-with-a-hashed-bearer-token.md) says. A read takes its access labels from it, and its record takes its identifier. It replaces the `access` field FL-108 added, so that the labels a read filters by and the caller it records cannot disagree.
2. **A read is answered only once it is recorded.** `recall`, `getFactHistory` and `listPendingProposals` record the read after it, through `MemoryStore.recordRead`, with the facts returned or the code of the error. When the record cannot be written, the read fails with that error and returns nothing.
3. **A failed read is recorded too**, with its error code and no facts: a caller asking for a fact it may not read is answered `not_found` and leaves a record of the attempt.
4. **A refused request is recorded by the API and does not wait on the log.** A request with no token, or a token that matches no caller in the namespace of its path, is recorded with no caller, the outcome `unauthorized` and no facts ([ADR 0033](0033-a-token-is-looked-up-within-its-namespace.md)). It is answered 401 whether or not the record is written; a failure is logged. A path whose namespace is not valid names no namespace to record it in.
5. **The facts of a record are a JSON array in its row**, and listing by fact reads the records of the namespace. A person lists the log with `reads list`, by caller, by fact or by a half-open period, newest first, with a limit.

## Why

- **A read the log does not hold is a gap in the audit** that HIPAA's audit controls ask for ([`healthcare-rules.md`](../../research/industries/healthcare-rules.md), H2). Failing the read costs a caller an answer; answering it would cost the record.
- **One value for the caller** cannot be set for one purpose and forgotten for the other.
- **A refused request has no data to hold back.** Failing it harder than 401 would change nothing for the caller, while a log that cannot be written would turn every refusal into a server error.
- **A JSON array is the simplest thing that works.** How many reads a deployment makes is not measured; a table of record and fact can be added by migration, filled from the arrays, when listing by fact needs an index.

## Alternatives rejected

- **Recording after answering, without waiting, as fact usage is.** A lost usage count changes a ranking; a lost read record hides a read.
- **Recording in the API's routes.** ADR 0032 places it where the read happens, so that a second transport, such as MCP over HTTP, records its reads without its own code.
- **A table of record and fact now.** One insert per fact returned, for a listing that no measurement asks to be fast.

## Consequences

- Every read by a caller costs one insert inside the request. The benchmark of REQ-35 measures it.
- Refused requests can fill the log as fast as the API answers them: about 4,700 a second in one process on the machine of the FL-109 evidence. Whether a limit belongs in Kronomind or in what serves it is Q-88.
- The MCP server over stdio, maintenance and the commands a person runs record nothing: they have no caller.
