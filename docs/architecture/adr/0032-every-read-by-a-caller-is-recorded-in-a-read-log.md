# Every read by a caller is recorded in a read log, separate from the audit log

Status: accepted, by the owner on 2026-11-28.

A read by a caller writes one **read record** to a new table, `read_record`, separate from the audit log: an identifier, the namespace, the caller, when, the kind of read (`recall`, `get_fact`, `fact_history`, `list_proposals`, or a refused request), the outcome (`ok` or the error code), and the identifiers of the facts returned. It holds no query text and no fact text. Rows are never updated or deleted, enforced by triggers like the other tables.

The use case that reads writes the record after the read, through a store method, as `recall` records fact usage today (FL-055). A refused request, for a bad token or a namespace not allowed, is recorded by the API, with no facts. A read with no caller writes nothing. A person lists the records with a command, by caller, by fact or by time.

## Why

- **HIPAA audit controls "record and examine activity"**, and the activity review names "access reports" ([`healthcare-rules.md`](../../research/industries/healthcare-rules.md), H2, H3). The audit log records changes only.
- **A separate table**, because reads outnumber changes by far, and the research says read auditing should be "a new, separate log table; high volume" ([`other-industries.md`](../../research/industries/other-industries.md)). FHIR R4 keeps reads and queries in AuditEvent, apart from the records (F9).
- **No query text.** A question can itself be sensitive, such as a name with a diagnosis; identifiers alone say who saw what, and leave nothing to purge.
- **Written where the read happens.** A use case that reads is the one place that knows which facts were returned; the API only knows the response.

## Alternatives rejected

- **The audit log.** Its rows are changes to memory, each with a change set; a read is not one.
- **A log in the API only, such as access logs.** It records requests, not which facts a caller saw.
- **Keeping the query text.** For the reason above; it can be added as content, purgeable, if a deployment needs it.

## Consequences

- Each read by a caller costs one insert. The benchmark of REQ-35 measures it before the item is done.
- Retention is the deployment's decision; Kronomind keeps every record. HIPAA's six-year retention of documentation (H4) is a deployment's matter.
- A purge leaves read records alone: they hold identifiers only.
