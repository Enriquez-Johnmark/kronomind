# A caller sees only the sources it may read, and writes are not filtered

Status: accepted, by the owner on 2026-11-28, in the grilling round of FL-108. The rule for proposals was the author's recommendation, accepted by the owner in advance and confirmed after review on the same day. It refines [ADR 0031](0031-access-labels-sit-on-sources-and-facts-inherit-them.md), which decides when a fact is visible.

ADR 0031 decides that a fact is visible to a caller when at least one of its sources is open or carries one of the caller's labels. This record decides what the caller then sees of it, and what stays unfiltered:

1. **A visible fact comes with only the sources the caller may read.** A fact stated by an open record and by a ward's record shows the caller without that ward's label the open record alone.
2. **A change's explanation is shown only from a source the caller may read.** In fact history, an audit entry whose explaining source is hidden has no explanation.
3. **A hidden fact is left out of history entirely, but a link to it keeps its identifier.** A visible fact that superseded a hidden one still says `superseded_by_fact_id`, or `supersedes`, with the hidden fact's identifier.
4. **A pending proposal is listed for a caller only when its stored fact is visible and its own source can be read.** The proposal's source holds the new statement, so a proposal from a hidden source would show its text.
5. **Writes are not filtered.** An operation that changes a fact reads it whole, and the search for conflict candidates reads every live fact, because the store enforces the single-value rule over all of them at commit. What a write returns to a caller is read with the caller's access.
6. **A caller labels what it records only with its own labels.** Over HTTP, a source may carry one access label, which must be one of the caller's; with none, the source is open.

## Why

- **A source is a record, and its locator names it.** A locator such as a FHIR reference to a psychiatric encounter, or the content of a note, tells a caller what the record says. Showing a hidden source on a visible fact would undo the label.
- **Identifiers hold no content.** A fact identifier is a random UUID. Removing links to hidden facts would change what the facts themselves say, and leave a history that no longer explains why a fact ended.
- **The single-value rule cannot see less than the store.** A filtered search for conflicts would miss a hidden fact that the commit then refuses, and the caller would get a conflict with no reason.
- **Labelling with another's label would hide a fact from its author's peers, or show it to the wrong ward.**

## Alternatives rejected

- **Hiding a visible fact when any of its sources is hidden.** ADR 0031 rejected it.
- **Removing hidden facts' identifiers from links.** For the reason above; a deployment that needs it can map identifiers at its edge.
- **Filtering conflict candidates by the caller.** For the reason above.
- **Listing a proposal by its stored fact alone.** It would show the new statement of a hidden source.

## Consequences

- A caller can learn that a hidden fact exists, from an identifier in a link, or from the identifiers in the store's own conflict message if two writers race. It never learns its text.
- A caller's write can conflict with, restate or, under `automatic`, supersede a fact it cannot read. Under `human_approval`, as in the healthcare domain, the change waits as a proposal that the caller cannot list. A restatement adds the caller's source to the fact, which then becomes visible to that caller.
- The reads of maintenance, purge and the commands a person runs pass no caller and see everything.
