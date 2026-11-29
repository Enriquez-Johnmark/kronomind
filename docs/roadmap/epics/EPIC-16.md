# EPIC-16: Patient rights and patient identity on invented data

| | |
|---|---|
| Status | Completed |
| Phases | 6 |
| Packages | `@kronomind/core`, `@kronomind/storage`, `@kronomind/graph-rag`, `@kronomind/maintenance`, `apps/api`, `apps/mcp-server` |
| Requirements | REQ-34, REQ-35 |

Terms in bold are defined in [`GLOSSARY.md`](../../../GLOSSARY.md). Where another document disagrees with [`INTERFACES.md`](../../architecture/INTERFACES.md), `INTERFACES.md` wins.

The fourth stage of the healthcare proof, after [EPIC-15](EPIC-15.md), planned with the owner in `grilling` rounds on 2026-11-28 and 2026-11-29. **Nothing here makes Kronomind ready for patient data**; tests and demos use invented data only ([ADR 0026](../../architecture/adr/0026-healthcare-proof-before-phase-4.md)).

## Outcome

A statement of disagreement, and the request, denial and rebuttal around it, stay linked to the fact they are about and travel with it in every read, as 45 CFR 164.526 asks ([`patient-amendment-rights.md`](../../research/industries/patient-amendment-rights.md)). Duplicate records of one patient are joined only when a person approves. Recording a fact is a read in the read log (Q-89).

## Scope

- Research and two ADRs (FL-111 to FL-113).
- The read kind `record_fact` (FL-114).
- **Annotations**: the store and the read path, then the command and the API (FL-115, FL-116).
- Merge **proposals** (FL-117).
- A test and a demo section on an invented patient (FL-118), and a review of the epic.

## Out of scope

- Importing annotations from FHIR (Q-90).
- The caller in the audit log (Q-91).
- Postgres: [EPIC-10](EPIC-10.md).
- The three open decisions EPIC-14 keeps deferred.

## Boundaries and constraints

- **Writes go through one door** ([`architecture.md`](../../../.claude/rules/architecture.md)).
- **Schema changes are new migrations**, in both stores, with the contract suite extended ([`data.md`](../../../.claude/rules/data.md)).
- **Annotations are in the read path every lane shares**, never only in a route (ADR 0036).

## Dependencies

| Epic | Why |
|---|---|
| [EPIC-15](EPIC-15.md) | Callers, access labels and the read log, which annotations and the new read kind build on |
| [EPIC-09](EPIC-09.md) | The duplicate entity job and the reversible merge that merge proposals build on |

## Deliverables

- ADR 0036 and ADR 0037, and one research document.
- Migrations for the read kind, annotations and merge proposals, with the contract cases.
- The `annotations` command, a route for them, and the `proposals` command deciding merges.

## Success criteria

- In both stores, every read that returns a fact returns its annotations, and a caller who may read a fact reads all of them.
- Under `human_approval`, no entity merge happens without a person's approval.

## Open decisions

None. The owner decided the design on 2026-11-28 and 2026-11-29 (FL-112, FL-113, Q-89).

## Review

On 2026-11-29, after FL-118, the `code-review` skill reviewed everything since `f2177b9` on two axes, standards and spec, each by an agent with a fresh context. The owner had accepted the author's recommendations in advance.

- **Fixed** (`2d5c528`, `e21f8d3`, `f675855`, `4dc6a23`, `8ec49ea`):
  - a recording refused for its input or for a conflict was logged as a `record_fact` read, against Q-89; it now answers with no fact and writes no read record, which changes what FL-114's evidence says of a failed recording;
  - the answer to recording a fact, and the recall hook, gave a fact without its annotations; both now carry them, through one shared output mapping;
  - a pair could be proposed for a merge twice by two overlapping runs; both stores now refuse a second proposal for a pair, either way round, inside the commit (contract case F5, registered count 129);
  - the in-memory store gave annotations in recording order and SQLite by time; both now give them oldest first;
  - tests that checked several behaviours were split, the merge proposal tests moved beside their three operations, the single-valued predicates of a merge come from one helper, and two comments were made true.
- **Not pursued, with the reason:**
  - the identifier checks of `annotation` and `proposed_entity_merge` read across namespaces, as those of every other table do, since identifiers are unique in the whole database;
  - a merge proposal's audit actions are those of every proposal, told apart by their `detail`;
  - a released migration's unclear comment (0017) is not edited;
  - the kinds `amendment_request` and `amendment_denial` keep the rule's own word, which the glossary otherwise avoids;
  - the test fixtures give patients the test domain's entity type;
  - the trigger of a caller's writes over the API stays `agent`, as before; who wrote is Q-91;
  - under `automatic`, a pair rejected under `human_approval` could be merged; a domain's policy is fixed, so it is recorded here only.
- **CI:** run 287, on `460f569` with all eight work items, passed every job. Runs 288 and 289, on the review's fixes, ended in `startup_failure` with no job created, and so did a re-run of 289; the workflow file did not change. The fixes are verified by `pnpm check` in the session only, with 172 test files and 1,664 tests passed, until CI starts again. CI started again with run 291, on `58a6412`, which holds every fix, and passed every job.

## Work items

| ID | Title | Phase | Depends on | Status |
|---|---|---|---|---|
| FL-111 | The right to amend and FHIR R4 read in primary sources | 6 | None | Completed |
| FL-112 | ADR: annotations linked to a fact | 6 | FL-111 | Completed |
| FL-113 | ADR: an entity merge waits for a person under human approval | 6 | None | Completed |
| FL-114 | Recording a fact is a read | 6 | None | Completed |
| FL-115 | Annotations in the store and the read path | 6 | FL-112 | Completed |
| FL-116 | Annotations recorded by a person and by a caller | 6 | FL-115 | Completed |
| FL-117 | Merge proposals under human approval | 6 | FL-113 | Completed |
| FL-118 | An invented patient with a disputed fact and a duplicate record | 6 | FL-114, FL-116, FL-117 | Completed |

### FL-111: The right to amend and FHIR R4 read in primary sources

| | |
|---|---|
| Status | Completed |
| Phase | 6 |
| Depends on | None |
| Requirements | REQ-34 |
| Components | `docs/research/industries/` |

**Objective.** Find what a record keeper must do with a request to amend a record, and what FHIR R4 defines for it.

**Background.** EPIC-14 left annotations for a statement of disagreement open; HIPAA 164.526(d)(4) asks for them ([`healthcare-rules.md`](../../research/industries/healthcare-rules.md), H1).

**Outcome.** A research document with sourced, labelled findings.

**Scope.**
- 45 CFR 164.526 and 164.530(j) in full; FHIR R4 and the HL7 corrections guide.

**Non-goals.**
- A design: FL-112.

**Functional requirements.**
1. Each finding has its source, its access date and a confidence label.

**Technical requirements.**
- The format of the other research documents.

**Constraints.**
- [`engineering-principles.md`](../../../.claude/rules/engineering-principles.md), "Accuracy".

**Acceptance criteria.**
- [x] The document exists, and what could not be read is an open question.

**Validation.** Review of the document.

**Completion evidence.** The commits and the `pnpm check` output.

**Recorded evidence.** Done on 2026-11-28 and 2026-11-29 in a cloud session: [`patient-amendment-rights.md`](../../research/industries/patient-amendment-rights.md), read by an agent of the session from eCFR, through its versioner API, and from hl7.org. Every hhs.gov page answered 403, so HHS guidance is Q-92; the corrections guide's profiles are Q-90.

### FL-112: ADR: annotations linked to a fact

| | |
|---|---|
| Status | Completed |
| Phase | 6 |
| Depends on | FL-111 |
| Requirements | REQ-34 |
| Components | `docs/architecture/` |

**Objective.** Decide how a request to amend, its denial, a statement of disagreement and a rebuttal are linked to a fact.

**Background.** FL-111.

**Outcome.** An accepted ADR 0036.

**Scope.**
- ADR 0036, listed in `DECISIONS.md`, and the glossary term annotation.

**Non-goals.**
- Any code.

**Functional requirements.**
1. The ADR names the alternatives rejected.

**Technical requirements.**
- The format of the other ADRs.

**Constraints.**
- [`domain-modeling`](../../../.claude/skills/domain-modeling/SKILL.md).

**Acceptance criteria.**
- [x] ADR 0036 is accepted by the owner.

**Validation.** Review by the owner.

**Completion evidence.** The commits and the `pnpm check` output.

**Recorded evidence.** Settled by the owner on 2026-11-29 in `grilling` rounds 3 and 4: four kinds on the denial path, an accepted amendment a correction; an annotation with its text in a source, through `commit`; no FHIR import; returned with its fact by every read; visible to whoever reads the fact; in order; written by a command and over the API; kept through purge as a marker. [ADR 0036](../../architecture/adr/0036-an-annotation-is-linked-to-a-fact-and-travels-with-it.md) and the glossary's annotation and proposal record it.

### FL-113: ADR: an entity merge waits for a person under human approval

| | |
|---|---|
| Status | Completed |
| Phase | 6 |
| Depends on | None |
| Requirements | REQ-34 |
| Components | `docs/architecture/` |

**Objective.** Decide how a merge of duplicate entities waits for a person under `human_approval`.

**Background.** EPIC-14, "Patient merges under approval": under `human_approval` the duplicate job only reports.

**Outcome.** An accepted ADR 0037.

**Scope.**
- ADR 0037, listed in `DECISIONS.md`.

**Non-goals.**
- Any code.

**Functional requirements.**
1. The ADR names the alternatives rejected.

**Technical requirements.**
- The format of the other ADRs.

**Constraints.**
- [`domain-modeling`](../../../.claude/skills/domain-modeling/SKILL.md).

**Acceptance criteria.**
- [x] ADR 0037 is accepted by the owner.

**Validation.** Review by the owner.

**Completion evidence.** The commits and the `pnpm check` output.

**Recorded evidence.** Settled by the owner on 2026-11-29 in `grilling` round 2: a merge proposal in a table of its own, decided with the `proposals` command, never over the API, a rejected pair never proposed again, and no access label changed. [ADR 0037](../../architecture/adr/0037-an-entity-merge-waits-for-a-person-under-human-approval.md) records it.

### FL-114: Recording a fact is a read

| | |
|---|---|
| Status | Completed |
| Phase | 6 |
| Depends on | None |
| Requirements | REQ-34 |
| Components | `@kronomind/core`, `@kronomind/storage`, `@kronomind/graph-rag` |

**Objective.** Record the answer to recording a fact in the read log, as the owner decided for Q-89.

**Background.** Q-89; ADR 0035. `POST facts` returns the fact recorded or restated, read with the caller's access, and writes no read record.

**Outcome.** A read kind `record_fact`, written by `recordStructuredFacts` for a caller.

**Scope.**
- A migration that widens the kinds of `read_record`, in both stores, and the record written by the use case.

**Non-goals.**
- Recording a request refused for its input: it reads nothing.

**Functional requirements.**
1. A caller's recording writes one read record with the facts returned.
2. A recording with no caller writes nothing.

**Technical requirements.**
- A new numbered migration; the table is rebuilt with every row copied, as migration 11 did.

**Constraints.**
- [`data.md`](../../../.claude/rules/data.md).

**Acceptance criteria.**
- [x] A test shows the record of a recording by a caller, and none for no caller.
- [x] A migration test shows every row kept.
- [x] `pnpm check` passes.

**Validation.** Contract, migration and use-case tests, and `pnpm check`.

**Completion evidence.** The commits and the `pnpm check` output.

**Recorded evidence.** Done on 2026-11-29 in a cloud session on Linux x64 with Node.js 22, test-first with the `tdd` skill, as the owner decided for Q-89.

- **The change** (`d437491`): migration `0016_read_record_of_recording.sql` rebuilds `read_record` with the kind `record_fact`, copying every row, and makes its indexes and triggers again; `READ_KINDS` gains it; `recordStructuredFacts` records the facts it answers a caller with through `recordReadOfCaller`, as recall does. A recording that fails is recorded with its error code, as every read of ADR 0035 is.
- **The seams:** `read-record-kinds-migration.test.ts`, the new kind accepted, an unknown one refused, the triggers kept, and two records of an earlier database read the same after the upgrade; a use-case test, one record for a caller and none for no caller; the API's read-log test now starts with the recording. Each was seen red first, but the upgrade test, which passed before the migration existed; by hand, the migration without its copy of rows failed it, and the use case without its record failed its test. Both were restored.
- **The documentation** (`8092168`): `INTERFACES.md` and `SCHEMA.md`.
- **CI:** run 275, on `8092168`, passed every job.
- **Not run:** Node.js 24 and 26 locally.
- **`pnpm check`:** 161 test files and 1,607 tests passed.

### FL-115: Annotations in the store and the read path

| | |
|---|---|
| Status | Completed |
| Phase | 6 |
| Depends on | FL-112 |
| Requirements | REQ-34, REQ-35 |
| Components | `@kronomind/core`, `@kronomind/storage` |

**Objective.** Store annotations and return them with their fact from every read, as ADR 0036 decides.

**Background.** ADR 0036.

**Outcome.** An annotation change in `commit`, a table by migration, and an `annotations` field on every fact a read returns.

**Scope.**
- The type, the change and its audit entry, the operation that records one in order, the migration, and the read path of both stores.

**Non-goals.**
- The command and the API route: FL-116.

**Functional requirements.**
1. An annotation out of order is refused with `invalid_input`.
2. Every read that returns a fact returns its annotations.
3. A purge of an annotation's source leaves the annotation with the marker.

**Technical requirements.**
- A new numbered migration; the contract suite gains the cases.

**Constraints.**
- [`data.md`](../../../.claude/rules/data.md); [`architecture.md`](../../../.claude/rules/architecture.md), "Writes go through one door".

**Acceptance criteria.**
- [x] Contract tests show annotations returned by each read, in both stores.
- [x] A test refuses each kind out of order.
- [x] The benchmark of REQ-35 is run before and after.
- [x] `pnpm check` passes.

**Validation.** The storage contract suite, operation tests, the benchmark and `pnpm check`.

**Completion evidence.** The commits and the `pnpm check` output.

**Recorded evidence.** Done on 2026-11-29 in a cloud session on Linux x64 with Node.js 22, test-first with the `tdd` skill, to the design the owner settled in the `grilling` rounds (ADR 0036).

- **The store** (`9445f1f`): `Annotation` and `ANNOTATION_KINDS` in core, an `annotations` field on `FactWithSources`, the change `record_annotation` with the audit action `fact.annotated` on the fact, the operation `annotation` and the reason code `annotated`; migration `0017_add_annotation.sql` in SQLite; both stores read the annotations of every fact they return, with the sources that hold their text, in the read path every lane shares.
- **The operation** (`3bcf642`): `recordAnnotation` in core, which reads the fact with the caller's access, refuses an empty text and a kind out of order, and commits the source and the annotation.
- **The seams:** contract cases D1 to D5 in both stores, raising the registered count from 119 to 124: an annotation with its text returned by `getFact`, `listFacts`, both lanes and the proposals; an unknown fact, an unrecorded source and a taken identifier refused; a purge leaving the annotation with the marker; a caller reading the annotations of a fact it may read, and an annotation never making a hidden fact visible; the audit entry; `annotation-migration.test.ts`; four operation tests. Each was seen red before it was made green, but the migration test, written after the migration; by hand, the update trigger left out failed it, the SQLite read without annotations failed D1, D3 and D4, and the operation without its order check failed its test. All were restored.
- **The benchmark of REQ-35**, before at `88e9311` and after at `3bcf642`, every budget met: recall p95 for no caller 43.9 and 39.5 ms at 10,000 facts, 255.0 and 256.1 ms at 100,000; for a caller with a label 45.1 and 43.3 ms, 333.5 and 330.9 ms. The synthetic namespace holds no annotations, so this measures the extra query, not the reading of many annotations.
- **Differs from the item as written:** nothing. The lint check caught an assignment in an expression in a contract case; the commit waited for the check, which then passed.
- **The documentation** (`9588d1c`): `INTERFACES.md`, `SCHEMA.md` and `SYSTEM-BOUNDARIES.md`.
- **CI:** run 278, on `9588d1c`, passed every job.
- **Not run:** Node.js 24 and 26 locally.
- **`pnpm check`:** 163 test files and 1,623 tests passed.

### FL-116: Annotations recorded by a person and by a caller

| | |
|---|---|
| Status | Completed |
| Phase | 6 |
| Depends on | FL-115 |
| Requirements | REQ-34 |
| Components | `apps/mcp-server`, `apps/api`, `@kronomind/transport-json` |

**Objective.** Let a person record and list annotations with a command, and a caller over the HTTP API.

**Background.** ADR 0036.

**Outcome.** `annotations add` and `annotations list`, a route `POST facts/<id>/annotations`, and annotations in the JSON of every fact.

**Scope.**
- The command, the route, and the JSON shapes.

**Non-goals.**
- An import from FHIR (Q-90).

**Functional requirements.**
1. A caller annotates only a fact it may read; another answers 404.
2. Annotations appear with each fact in recall, history and proposals.

**Technical requirements.**
- The route translates, calls one use case, and translates the result.

**Constraints.**
- [`architecture.md`](../../../.claude/rules/architecture.md).

**Acceptance criteria.**
- [x] Command and API tests record, list and refuse.
- [x] `pnpm check` passes.

**Validation.** Command and API tests, and `pnpm check`.

**Completion evidence.** The commits and the `pnpm check` output.

**Recorded evidence.** Done on 2026-11-29 in a cloud session on Linux x64 with Node.js 22, test-first with the `tdd` skill. The owner accepted the author's recommendations in advance; the decisions taken that way are that an annotation made over the API has the trigger `agent`, as a fact recorded over it has; that the JSON of a fact gives each annotation with its text, unlike a source, whose content it leaves out, because the text must go with the fact (45 CFR 164.526(d)(5)); and that annotating writes no read record, since it answers with no fact.

- **The JSON** (`2625921`): `FactOutputSchema` gains `annotations`, each with its identifier, kind, text and recording time, so recall, history and proposals carry them in both apps.
- **The use case, the route and the command** (`d6c3360`): `annotateFact` in graph-rag refuses a text that holds a secret, then calls `recordAnnotation`; `POST facts/<id>/annotations` in the API, for the request's caller; `annotations add <fact-id> --kind <kind> --file <file>` and `annotations list <fact-id>` in the MCP server's commands.
- **The seams:** a test of the JSON; two use-case tests, one recording and one refusing a secret; an API test, the caller of a fact annotating it and reading the annotation back in recall, another caller answered 404, an unknown kind 400; two parser tests and three command tests. Each was seen red before it was made green. By hand, the route annotating with no caller failed its test, and was restored.
- **The documentation** (`51fbbad`): `MCP-TOOLS.md` and both apps' guides.
- **CI:** run 281, on `51fbbad`, passed every job.
- **Not run:** Node.js 24 and 26 locally.
- **`pnpm check`:** 165 test files and 1,632 tests passed.

### FL-117: Merge proposals under human approval

| | |
|---|---|
| Status | Completed |
| Phase | 6 |
| Depends on | FL-113 |
| Requirements | REQ-34 |
| Components | `@kronomind/core`, `@kronomind/storage`, `@kronomind/maintenance`, `apps/mcp-server` |

**Objective.** Let the duplicate job propose a merge under `human_approval`, and a person decide it, as ADR 0037 decides.

**Background.** ADR 0037.

**Outcome.** A merge proposal table by migration, the job storing proposals, and the `proposals` command deciding them.

**Scope.**
- The type, the changes, the migration, the job, and the command.

**Non-goals.**
- A route of the HTTP API.

**Functional requirements.**
1. Approving merges the two entities, reversibly.
2. Rejecting changes nothing, and the pair is never proposed again.

**Technical requirements.**
- A new numbered migration; the contract suite gains the cases.

**Constraints.**
- [`data.md`](../../../.claude/rules/data.md).

**Acceptance criteria.**
- [x] Contract tests record, list and decide merge proposals in both stores.
- [x] A job test proposes, and does not propose a rejected pair again.
- [x] `pnpm check` passes.

**Validation.** The contract suite, job and command tests, and `pnpm check`.

**Completion evidence.** The commits and the `pnpm check` output.

**Recorded evidence.** Done on 2026-11-29 in a cloud session on Linux x64 with Node.js 22, test-first with the `tdd` skill, to ADR 0037. The owner accepted the author's recommendations in advance; the decisions taken that way are that a merge proposal reuses the audit actions `proposal.recorded`, `proposal.approved` and `proposal.rejected`; that approving commits the merge and the decision together, so a refused merge leaves the proposal pending; that the job counts a new proposal as flagged, with the reason `merge_proposed` and its identifier; and that `proposals list` names both entities, read in one pass over the namespace's entities when a merge proposal is pending.

- **The store** (`d7482b1`): `EntityMergeProposal`, the changes `record_merge_proposal` and `decide_merge_proposal`, `MemoryStore.listEntityMergeProposals`, and migration `0018_add_proposed_entity_merge.sql`, in both stores.
- **The operations** (`fefeaf6`): `proposeEntityMerge`, `approveEntityMergeProposal` and `rejectEntityMergeProposal`, the last two for a person only.
- **The job** (`1f7c8dc`): under `human_approval`, `findDuplicateEntities` proposes a pair it finds to be the same, and skips a pair that has a proposal, pending or decided.
- **The command** (`bdcdc55`): `proposals list`, `approve` and `reject` take merge proposals too.
- **The seams:** contract cases F1 to F4 in both stores, raising the registered count from 124 to 128: a proposal recorded pending and listed, decided once, refused for an unknown entity or a taken identifier, and approved in one commit with its merge, or neither; `merge-proposal-migration.test.ts`; three operation tests; two job tests, proposing once and never again after a rejection; three command tests on an in-memory store. Each was seen red before it was made green, but the migration test, written after the migration; by hand, the trigger without the clause on `from_entity_id` failed it, as did approval without its decision the operation test. Both were restored.
- **The documentation** (`57d814d`): `INTERFACES.md`, `SCHEMA.md`, `SYSTEM-BOUNDARIES.md` and the MCP server's guide.
- **CI:** run 284, on `57d814d`, passed every job.
- **Not run:** Node.js 24 and 26 locally.
- **`pnpm check`:** 168 test files and 1,649 tests passed.

### FL-118: An invented patient with a disputed fact and a duplicate record

| | |
|---|---|
| Status | Completed |
| Phase | 6 |
| Depends on | FL-114, FL-116, FL-117 |
| Requirements | REQ-34 |
| Components | `apps/api`, `apps/mcp-server` |

**Objective.** Show, on invented data, a statement of disagreement travelling with its fact and a duplicate patient joined by a person.

**Background.** The healthcare proof of EPIC-13 to EPIC-15.

**Outcome.** A test on both stores and a section of the demo.

**Scope.**
- An API test and a demo section on invented records.

**Non-goals.**
- Real data of any kind.

**Functional requirements.**
1. A caller who reads the disputed fact reads its annotations, and the read log holds the read.
2. A merge waits until a person approves it.

**Technical requirements.**
- Invented data only, as ADR 0026 requires.

**Constraints.**
- [ADR 0026](../../architecture/adr/0026-healthcare-proof-before-phase-4.md).

**Acceptance criteria.**
- [x] The test passes on both stores.
- [x] `pnpm check` passes.

**Validation.** The test and `pnpm check`.

**Completion evidence.** The commits and the `pnpm check` output.

**Recorded evidence.** Done on 2026-11-29 in a cloud session on Linux x64 with Node.js 22.

- **The API test** (`ca6b3bf`): `disputed-fact.test.ts`, on the in-memory store and on SQLite, imports two invented records of one invented patient, written in two forms of one reference, `Patient/invented-a` and `Patient/Invented_A`. A records caller adds the request, the denial, the statement of disagreement and the rebuttal to the allergy over the API; a clinician's recall returns the allergy with all four, in order, and the read log holds the recall. A merge proposal keeps the two records apart until a person approves it, after which recall reads both facts under one patient. The API may not import `@kronomind/maintenance` (SYSTEM-BOUNDARIES), so the test proposes the merge with `proposeEntityMerge`, as the job does; the job's own tests are FL-117's. The test passed on its first run, since it joins finished slices; by hand, the SQLite read without annotations failed it, and was restored.
- **The demo** (`4d8bcbc`, `ed0edbd`): section 7 of `demo healthcare` runs the same on a third invented patient, with the real duplicate job, and shows the patient's records before and after a person's approval.
- **CI:** run 286, on `ed0edbd`, passed every job.
- **Not run:** Node.js 24 and 26 locally; the demo over HTTP.
- **`pnpm check`:** 169 test files and 1,654 tests passed.
