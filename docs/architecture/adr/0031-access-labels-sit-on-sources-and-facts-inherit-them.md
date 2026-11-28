# Access labels sit on sources, facts inherit them, and the read path filters by them

Status: accepted, by the owner on 2026-11-28.

An **access label** is a short text on a source, such as `ward:cardiology`, in a new nullable column `source.access_label`. A source with no label is open to every caller of its namespace. A caller holds a set of labels. A fact is visible to a caller when **at least one of its sources** is open or carries one of the caller's labels; a caller without access to any of a fact's sources does not see the fact at all.

The filter is part of the one read path, in every store: each read that returns facts, entities' facts, history, proposals or a count takes the caller's labels with its time filter, and applies both in the same query. A read with no caller, from the MCP server over stdio or a maintenance job, has no access filter, as today. The FHIR import labels each source from its resource's `meta.security` codes where the caller asks it to, and leaves it open otherwise.

## Why

- **Permissions originate where the data does.** A record belongs to a ward, a team or a case, and the facts taken from it inherit that; the research found labels "inherited from the source" in every domain that needs them ([`other-industries.md`](../../research/industries/other-industries.md), table (a)).
- **One read path, one filter.** Each retrieval lane, history and count already go through the store's reads with a time filter; the access filter sits beside it, so no lane can forget it. A filter in a route would be bypassed by another path (ADR 0029). The contract suite then proves, in every store, that a caller without access gets no fact taken only from that source "from any retrieval lane, from fact history, or from a count" (EPIC-12).
- **Visible through any source** matches what a fact is: a restatement adds a source because a second record said the same thing, and a caller allowed that second record may know it.
- **Additive.** A nullable column and a table of caller labels change no existing row's meaning.

## Alternatives rejected

- **A label on each fact.** A fact has no permissions of its own; copying them from sources at recording time goes stale when a source is added.
- **Visible only when every source is allowed.** A fact stated by an open record would then be hidden because a restricted record also said it.
- **Postgres row-level security.** It exists only in one store; it may come later in front of the same rule.
- **Labels in the API only.** For the reason above.

## Consequences

- **Entity names are not filtered.** An entity, such as a patient's reference, has no source; a caller of a namespace can learn that an entity exists through a read that names it, though not its facts. Recorded as an open question; erasure of an entity name is Q-84.
- **A label change on a source does not exist**, because sources are never updated. A source's permissions changing later is EPIC-12's open question.
- Every read query gains a condition, measured by the benchmark of REQ-35 before the item is done.
