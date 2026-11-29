# An annotation is linked to a fact, never changes it, and travels with it in every read

Status: accepted, by the owner on 2026-11-29, in the grilling rounds that planned [EPIC-16](../../roadmap/epics/EPIC-16.md).

An **annotation** is a note linked to one fact, of one of four kinds: a request to amend the fact, its denial, the statement of disagreement of the person the fact is about, or a rebuttal. Its text is the content of a source of its own. It is written through `commit`, as a change with an audit entry, and is never updated or deleted; a purge of its source replaces the text with the marker and leaves the annotation, its kind and its link.

- **It never changes the fact.** The fact keeps its statement, its valid time and its sources. An accepted amendment is not an annotation: it is a correction, which invalidates the fact and links it to the one that replaces it, and the request may be its source.
- **It follows its fact.** Every read that returns a fact returns the fact's annotations, in both stores, in the read path every lane shares. Whoever may read the fact reads all its annotations; an annotation's source carries no access label, and an annotation's source is not a source of the fact, so it never makes a fact visible.
- **It comes in order.** A denial needs an earlier request on the fact, a statement of disagreement an earlier denial, and a rebuttal an earlier statement. The operation in core refuses one out of order with `invalid_input`.
- **A person or a caller writes it.** A person with a command; a caller over the HTTP API, only on a fact it may read, answered 404 as for history otherwise. It is not imported from FHIR in this epic.

## Why

- **The rule links four items to the record on a denial**, "append or otherwise link" (45 CFR 164.526(d)(4)), and the material, or a summary, must go "with any subsequent disclosure of the protected health information to which the disagreement relates" (d)(5) ([`patient-amendment-rights.md`](../../research/industries/patient-amendment-rights.md), A1, A3). A read in the one read path cannot leave them out.
- **A disagreement is not a fact.** It has no valid time in the world; it is about a fact. As a source of the fact it would count as a record that states it.
- **Its text is a record's content**, so it belongs in a source, where purge already reaches.
- **Following the fact's visibility** means a statement can never be hidden from someone who reads the fact it disputes, which (d)(5) asks.

## Alternatives rejected

- **An annotation as a fact**, or **as another source of the fact**: for the reasons above.
- **Annotations only in fact history.** Recall is how a fact usually reaches its reader.
- **An access label of its own.** It could then be hidden from a reader of its fact.
- **An import from FHIR now.** R4 defines nothing for it, and the HL7 corrections guide is trial use at maturity level 1 (A6, A8; Q-90).

## Consequences

- Every read that returns facts gains one query for their annotations, measured by the benchmark of REQ-35 before the work is done.
- How long annotations are kept is the deployment's decision, as the six years of 164.530(j) are (A4, A5); Kronomind keeps every one, and its text goes only by purge.
- Which caller wrote an annotation is not in the audit log, as for every write over the API (Q-91).
