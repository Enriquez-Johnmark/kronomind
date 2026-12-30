# @kronomind/adapters

The domain adapters: one module per domain, each giving its entity types, predicates, extraction instructions and correction policy as data ([ADR 0026](../../docs/architecture/adr/0026-healthcare-proof-before-phase-4.md)). Only a domain adapter knows its domain; `core`, `graph-rag` and the storage adapters stay generic.

It imports `@kronomind/core` and `@kronomind/graph-rag`, whose use cases the import calls. Only the two apps import it.

**Status:** the healthcare domain (FL-091), with negated facts (FL-097) and measured values (FL-100), and the FHIR R4 import, `importFhirResources` (FL-092), for a proof on invented data only. Kronomind is not ready for patient data. The software development domain moved here in FL-124. The customer support domain (FL-150) is shown on invented data only.

- Boundaries: [`docs/architecture/SYSTEM-BOUNDARIES.md`](../../docs/architecture/SYSTEM-BOUNDARIES.md)
- Work items: [`EPIC-13`](../../docs/roadmap/epics/EPIC-13.md), [`EPIC-20`](../../docs/roadmap/epics/EPIC-20.md)

## Customer support, and erasing a customer

A customer is an entity named by customer number, such as `Customer/C-1042`. When a customer asks to be erased, the `purge` command of `apps/mcp-server` removes the text of a source and every fact taken only from it. It leaves the names of entities. A question is an entity too, named by its text. **If a personal name or another personal detail was used in an entity's name, the erasure is not complete** ([Q-84](../../docs/research/OPEN-QUESTIONS.md)). The extraction instructions forbid it, and nothing checks that the model obeyed (Q-98). Whether a purge satisfies any law is a question for a professional (Q-64).
