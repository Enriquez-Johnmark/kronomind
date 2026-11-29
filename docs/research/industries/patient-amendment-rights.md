# The right to amend, and how FHIR R4 carries it

Accessed: 2026-11-28.

## Question

What must a record keeper do when a patient asks to amend a record, and what does FHIR R4 define for it? It decides how Kronomind links a request, a denial, a statement of disagreement and a rebuttal to a fact ([EPIC-16](../../roadmap/epics/EPIC-16.md)). Kronomind holds invented data only; nothing here makes it a record keeper's system.

Confidence labels: **confirmed** (read in the primary source), **likely**, **unverified**. The sources were read by an agent of the session; the eCFR text was fetched through its versioner API, which gave Title 45 as up to date on 2026-11-25.

## Findings

| # | Finding | Source | Confidence |
|---|---|---|---|
| A1 | An accepted amendment is made by "appending or otherwise providing a link to the location of the amendment" (c)(1). On a denial, the entity must "append or otherwise link" the request, the denial, "the individual's statement of disagreement, if any, and the covered entity's rebuttal, if any" (d)(4). | [45 CFR 164.526](https://www.ecfr.gov/current/title-45/section-164.526) | confirmed |
| A2 | The individual may submit "a written statement disagreeing with the denial ... and the basis of such disagreement", and the entity "may reasonably limit the length" (d)(2). The entity "may prepare a written rebuttal" and must give the individual a copy (d)(3). | same | confirmed |
| A3 | With a statement, the entity "must include the material appended ... or ... an accurate summary of any such information, with any subsequent disclosure of the protected health information to which the disagreement relates" (d)(5)(i). With none, the request and the denial go with later disclosures "only if the individual has requested such action" (d)(5)(ii), as the denial must tell them (d)(1)(iii). A standard transaction that cannot carry the material may have it sent separately (d)(5)(iii). | same | confirmed |
| A4 | The titles of the persons or offices that receive and process amendments are documented and kept as 164.530(j) requires (f). Required writings are kept "for six years from the date of its creation or the date when it last was in effect, whichever is later" (164.530(j)(2)). | same; [45 CFR 164.530](https://www.ecfr.gov/current/title-45/section-164.530) | confirmed |
| A5 | 164.526 sets no retention of its own for the linked material; the right lasts "for as long as the protected health information is maintained in the designated record set" (a)(1). That the six years of 164.530(j) apply to the denial and the statement, and that the linked material stays as long as the information it is about, is a reading, not text of the rule. | same | likely |
| A6 | FHIR R4 (4.0.1) defines no resource, element, code or guidance for a request to amend, a denial, a statement of disagreement or a rebuttal. "Amended" is only a status value, such as of Composition and Observation. Searched: the definitions bundle and the pages of Provenance, DocumentReference, Communication, CommunicationRequest, Task, Composition, Consent, AuditEvent, lifecycle and security. | [R4 definitions](https://hl7.org/fhir/R4/definitions.json.zip), [R4](https://hl7.org/fhir/R4/) | confirmed |
| A7 | R4's general links: `DocumentReference.relatesTo.code` "appends", "This document adds additional information to the target document", between two DocumentReferences only; `Provenance.target`; `Task.focus`, "The request being actioned or the resource being manipulated by this task"; `Communication.about`. | [documentreference](https://hl7.org/fhir/R4/documentreference.html), [provenance](https://hl7.org/fhir/R4/provenance.html), [task](https://hl7.org/fhir/R4/task.html), [communication](https://hl7.org/fhir/R4/communication.html) | confirmed |
| A8 | The HL7 implementation guide "Patient Request for Corrections" 1.0.0, trial use, maturity level 1, on FHIR 4.0.1, includes in its scope "communication of a disagreement statement from the patient if the request is denied", with Task and Communication. Only its home page was read. | [patient-corrections IG](https://hl7.org/fhir/uv/patient-corrections/) | confirmed for the home page |
| A9 | HHS guidance on the right to amend could not be read: every hhs.gov page answered 403. A search summary says its guidance asks for the dispute to be linked to the disputed information, and that a provider "must add" a statement of disagreement to the record. | hhs.gov, not read | unverified |

## What it means for Kronomind

- **Four items are linked to a fact on the denial path**, and an accepted amendment is a correction, which already links the old fact to the new one (A1). EPIC-16 stores the four as **annotations**.
- **An annotation goes wherever its fact goes** (A3): every read that returns a fact returns its annotations, and whoever reads the fact reads them.
- **Retention is the deployment's** (A4, A5): Kronomind keeps every annotation, and its text goes only by purge.
- **No FHIR import of annotations yet** (A6, A8): R4 defines nothing, and the guide is trial use.

## Open questions

- **unverified**: the HHS guidance of A9 (Q-92).
- The corrections guide's profiles, for an import later (Q-90).
