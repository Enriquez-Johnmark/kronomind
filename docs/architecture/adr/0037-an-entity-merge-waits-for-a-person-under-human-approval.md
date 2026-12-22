# Under human approval, an entity merge waits for a person as a proposal

Status: accepted, by the owner on 2026-11-29, in the grilling rounds that planned [EPIC-16](../../roadmap/epics/EPIC-16.md). Its point that only the command decides a merge is changed by [ADR 0042](0042-an-approver-who-did-not-propose-decides-over-the-api.md): an approver decides it over the API too.

Under the correction policy `human_approval`, the duplicate entity job no longer only reports a pair it finds to be the same entity: it stores a **merge proposal**, in a table of its own, naming the two entities and the stage that found them. A person decides it with the `proposals` command, beside the proposals that change a stored fact. Approving it runs the entity merge that exists, in one commit, which stays reversible with the undo of a merge. Rejecting it records the decision and changes nothing; a rejected pair is never proposed again, as a pair whose merge was undone is never merged again. Under `automatic` the job merges as it does today.

- **Only a person decides a merge, with the command.** No route of the HTTP API lists or decides one in this epic.
- **A merge changes no access label.** Labels sit on sources, not on entities: after a merge every caller still reads only the facts of the sources it may read.

## Why

- **Duplicate records of one patient are joined by a person** under `human_approval`, as every change to a stored fact is (FL-043, [EPIC-08](../../roadmap/epics/EPIC-08.md); and for the structured path, [ADR 0026](0026-healthcare-proof-before-phase-4.md)); a report with no way to act on it leaves the duplicate.
- **A table of its own**, because a proposed change is about one stored fact, with a supersession and a new fact; a merge is about two entities and has neither.
- **Command only**: a merge reaches every fact of two entities, whose sources may carry different labels, and entity names are not filtered by access ([ADR 0031](0031-access-labels-sit-on-sources-and-facts-inherit-them.md), Consequences). A caller deciding it would decide over facts it may not read.
- **Labels stay where they are**, so a merge cannot widen what any caller reads.

## Alternatives rejected

- **Widening `proposed_change` to a merge**: its stored fact, supersession and new fact would all be empty for a merge.
- **Merging under `human_approval` and asking a person to undo**: a person would find memory already changed.
- **A route of the API for merges**: for the reason above.

## Consequences

- A new table, by migration in both stores, with the contract suite extended.
- `proposals list` lists both kinds; `proposals approve` and `reject` take the identifier of either.
- Until a person decides, both entities keep their facts apart, and recall finds each as before.
