# A dose is a fact about one patient's use of one medication

Status: accepted by the author on 2026-12-22, under the owner's standing instruction to take the author's recommendations while away ("yes to all"). The owner has not seen this decision: it was found while building FL-143, after the grilling rounds, and it is marked for the owner's review.

A dose, such as "1000 mg twice daily", is a fact whose subject is one patient's use of one medication: an entity of type `medication_use`, named by the patient's reference and the medication, such as `Patient/invented-a metformin`. Its predicate is `dosed_as`, single-valued. Its object is the dose as the source writes it, amount, unit and frequency together, as one value with no unit column. Its valid time is when that dose was taken. One further fact, `medication_use_of`, links the use to the patient. The patient's `takes` fact stays as it is: it says the patient takes the medication, and the use says how much.

This amends point 1 of [ADR 0043](0043-a-document-version-is-one-source-remembered-over-the-api.md), which added no entity type or predicate: a letter that changes a dose needs one.

## Why

- **A changed dose must conflict.** `takes` holds many values, because a patient takes several medications at once. A dose in its object, as `metformin 1000 mg`, would be a new value beside `metformin 500 mg`: no conflict, no judge, no proposal, and memory would say the patient takes both doses. Found while writing the test of FL-143, before any code.
- **The use as subject keeps the conflict key unchanged.** It is the reason [ADR 0028](0028-a-measured-value-is-a-fact-about-a-measurement-series.md) gave for the measurement series: two doses of one medication for one patient at overlapping times conflict by the rule of [ADR 0010](0010-conflicts-are-keyed-by-subject-and-predicate.md), with no qualifier in the key, and doses of different medications do not.
- **A letter writes a dose as text.** "1000 mg twice daily" joins an amount, a unit and a frequency, often with a route. Splitting it would need a parse that a letter does not support; two doses are compared as the extractor gives them.

## Alternatives rejected

- **The dose in `takes`'s object.** No new names, but a changed dose would never reach a person, which is the reason the healthcare domain uses `human_approval`.
- **`takes` single-valued.** A patient takes many medications; every second one would conflict with the first.
- **A qualifier column in the conflict key.** Rejected in ADR 0028 for the same reason: it changes the deepest rule in `core` and in both stores, where an entity gives the same behaviour with no change to it.
- **The dose's amount in the value and its unit in `fact.object_unit`.** The unit column holds a unit of one measured quantity; a dose's frequency and route would still be left in the text.

## Consequences

- The healthcare domain gains the entity type `medication_use` and the predicates `dosed_as` and `medication_use_of`. No schema change: they are names in the domain.
- The FHIR import does not map a MedicationStatement's `dosage`; it still records `takes` only. Mapping it is left to the first scenario that needs it.
- A question about a patient's doses reaches them through `medication_use_of`, as results are reached through `measurement_of`.
- Whether a real model names the use the same way in every letter is part of Q-96: two names for one use would be two subjects, and their doses would not conflict.
