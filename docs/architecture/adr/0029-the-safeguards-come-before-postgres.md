# Caller identity, access control and read auditing come before Postgres

Status: accepted, by the owner on 2026-11-28.

Phase 4 is split. Its first part, [EPIC-15](../../roadmap/epics/EPIC-15.md), builds an HTTP API on the SQLite store with three safeguards: every request names a caller who proves who they are, a caller reads only the facts their access allows, and every read is recorded. Its second part, [EPIC-10](../../roadmap/epics/EPIC-10.md), keeps the Postgres store, the shared contract suite and the move of the software development domain. The MCP server over stdio stays as it is: one user, one namespace, no caller identity.

## Why

- **The safeguards are what keep any regulated use out of reach.** HIPAA requires unique user identification and audit controls that "record and examine activity", and names "access reports" in the activity review ([`healthcare-rules.md`](../../research/industries/healthcare-rules.md), H2, H3). Kronomind has none of them. A store on Postgres without them could not hold even a pilot with de-identified data; a store with them on SQLite could.
- **None of them needs Postgres.** A caller, an access label on a source and a log of reads are each a new table or a nullable column, and the access filter sits in the one read path that every lane already shares ([`other-industries.md`](../../research/industries/other-industries.md), "Can be added later by migration"). Built on SQLite first, the contract suite that tests them is ready when the Postgres store arrives, which then passes it as it passes every other case.
- **Postgres carries the most unverified questions.** Whether an exclusion constraint can be partial (Q-67), how its ranking differs from BM25 (Q-69), and how pgvector filters an approximate index all need spikes before a design. Doing them second keeps the first part small.

## Alternatives rejected

- **EPIC-10 as written, Postgres first.** It delivers scale before the safeguards, which nothing asks for yet, and leaves the healthcare work blocked behind it.
- **The safeguards in the MCP server over stdio.** A stdio server serves the one user who starts it. Identity there would be identity of nobody in particular.
- **The safeguards in the API layer only, with the store unchanged.** Access control in a route can be bypassed by any other caller of the use cases, and a count or a history read through another path would leak a fact. The filter belongs in the read path every lane shares; EPIC-12 asks that a caller without access gets no fact "from any retrieval lane, from fact history, or from a count".

## Consequences

- EPIC-15 is phase 4 and comes first; EPIC-10 keeps its number and its Postgres scope, and its open decision on "how a request names its namespace and proves who is calling" moves to EPIC-15.
- Each safeguard is decided in its own ADR before its code: caller identity, access labels, and the read log.
- Nothing here makes Kronomind ready for patient data. Agreements with every subprocessor, private deployment, encryption and a professional assessment remain (ADR 0026).
