# A predicate may override its domain's correction policy

Status: accepted, by the owner on 2026-12-30, in `grilling` round 3 of [EPIC-12](../../roadmap/epics/EPIC-12.md). Planned as FL-146 in [EPIC-20](../../roadmap/epics/EPIC-20.md).

A predicate definition gains an optional `correctionPolicy`, `automatic` or `human_approval`. When it is absent, the domain's policy applies, so the two domains that exist behave as before.

1. **A change to a fact follows the policy of that fact's predicate.** This holds wherever the policy is read for one fact: a conflict found by `remember`, a report through `changeFact`, feedback, a verification that contradicts a fact, and the archiving of an unused fact.
2. **An entity merge follows the domain's policy.** A merge joins two entities and every fact about them, so no single predicate can answer for it.
3. **One function in `core` answers "which policy applies to this predicate".** No caller reads the two fields itself.

## Why

- **One domain needs both.** In customer support, a help answer should be corrected at once, and the terms of a business policy only when a person approves. Today `Domain` has one policy for everything in it.
- **The predicate is already the unit of a conflict.** Conflicts are keyed by subject and predicate ([ADR 0010](0010-conflicts-are-keyed-by-subject-and-predicate.md)), and whether a predicate holds one value is already on its definition.

## Alternatives rejected

- **A policy per entity type.** Coarser: two predicates of one entity could not differ. Nothing needs it.
- **Two domains, one for each policy.** One server process serves one domain, so a customer's memory would be split over two processes.

## Consequences

- No schema change. A domain is data in code, and a stored fact or proposal does not record the policy.
- A domain's own policy matters even when every predicate overrides it, because merges follow it. This is why customer support is `human_approval` with two predicates `automatic`, and not the reverse: under `automatic`, a job could merge two customers with nobody looking.
