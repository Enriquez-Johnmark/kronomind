# A proposal is decided over the API by an approver who did not propose it, and a person's decision on a merge stands

Status: accepted, by the owner on 2026-12-22, in advance: the owner accepted the author's six recommendations in `grilling` round 1 of EPIC-11 before this record was written. The author took the remaining choices in advance, and they are marked below for the owner's review. It changes [ADR 0037](0037-an-entity-merge-waits-for-a-person-under-human-approval.md), 4, which kept the decision of a merge to the command.

1. **A caller may be an approver.** `Caller.canApprove` is set when the caller is created, with `callers add <name> --approver`, and never changes, as a caller never changes but by being revoked ([ADR 0030](0030-a-caller-proves-who-they-are-with-a-hashed-bearer-token.md)).
2. **Proposals are decided over the API,** both kinds: a proposed change to a fact and a proposed entity merge, each approved or rejected by its own route. The routes call one use case, which calls the decision operations of core, so the decision is committed and audited as from the command.
3. **Only an approver decides, and never a proposal of their own.** A caller that is not an approver is answered 403. A caller whose request made the proposal, as the audit entry of `proposal.recorded` names it ([ADR 0038](0038-a-change-names-the-caller-it-was-made-for.md)), is answered 403 too. The command, run by a person on the server, has no caller and keeps deciding as before. *Taken in advance:* the answer is 403, `forbidden`, a new error code, because a caller would act on it differently from `not_found`.
4. **A person's decision on a merge stands against maintenance.** The duplicate job already never merges again a pair whose merge was undone, and, under `human_approval`, never proposes again a pair with a merge proposal. It now also never merges, under any correction policy, a pair whose merge proposal a person rejected, so a namespace whose policy changes to `automatic` keeps the person's rejection. *Taken in advance:* this covers merges only. Under `human_approval` every automatic change to a fact is already a proposal; under `automatic`, a person's correction that a later agent restates is Q-94.
5. **An organisation is one namespace.** A caller belongs to one namespace and its token works only there ([ADR 0033](0033-a-token-is-looked-up-within-its-namespace.md)), so two organisations are kept apart by what exists. No organisation is modelled.
6. **No row-level security in Postgres now.** Every query filters on the namespace, and the contract suite checks it. It is revisited with private deployment.
7. **Listing merge proposals is a read.** It names patients' entities, so a caller's list of merge proposals is recorded in the read log with the kind `list_proposals` and no fact identifiers. *Taken in advance.*
8. **A caller decides only over facts it may read.** ADR 0037 kept merges to the command because a caller deciding one would decide over facts it may not read. So a caller decides a proposed change only if it may see it in the list of pending proposals, that is, read its stored fact and its own source; otherwise the answer is `not_found`, as for a proposal that does not exist. A decided proposal whose stored fact it may not read is `not_found` too, not `already_exists`, so the answer does not tell that it exists. A caller decides a merge proposal only if it may read every fact of the two entities, invalidated ones included; otherwise `forbidden`, since every caller of the namespace sees the merge proposal in the list. Two entities with more than 10,000 facts are refused too, rather than checked in part. *Taken in advance*, found while writing the routes.
9. **A fact's history shows the proposals over it.** Each fact of a history carries the audit entries of every proposal whose stored fact it is, pending and decided, beside its own, in the order committed. So the history names the caller each proposal was made for and the approver who decided it, and a rejected correction stays visible where the fact is read. A proposal's entry is shown with the explanation of its source only when the reader may read that source, as for any change. Asked for by the owner after review, on 2026-12-22 (FL-140).

## Why

- **A clinician cannot reach the server's command line.** Proposals and merges waited for a person with shell access; the API lets the people who know the records decide.
- **Four eyes.** A change should not be approved by whoever asked for it. The audit log already names the caller of each change set, so the rule needs no new record.
- **A rejected merge is a judgement.** Under `automatic`, the duplicate job checked only undone merges, so a pair a person rejected would be merged on its next run, and the person's decision undone without anyone seeing it.
- **One namespace per organisation** is what callers already are; a model of organisations would add a concept no route needs.

## Alternatives rejected

- **Every caller may approve.** A caller that records facts could then approve its own and others' changes unseen.
- **Roles beyond approver.** No route needs another.
- **Letting an approver decide over facts it may not read.** It would change, or join, a patient's facts from a ward it is not allowed to see.
- **Answering `not_found` to a caller that may not decide.** The proposal is visible to it; hiding it would answer a list and a decision differently.
- **The rule on human decisions for facts too, now.** It needs a test of when an agent's statement undoes a person's correction, which no scenario defines yet (Q-94).
- **Row-level security now.** A second enforcement of the partition, for a deployment that does not exist yet.

## Consequences

- Migration 0020 adds `caller.can_approve` in both stores.
- The approval of a change set names the approving caller, and the proposal's own audit entry names the proposing one.
- A namespace whose callers include no approver can decide proposals only by the command.
- The check that a caller may read every fact of a merge is made before the commit, not in it: a fact recorded between the two, from a source the caller may not read, is merged with the rest. Closing that gap needs the check inside the store's commit.
- Under `automatic`, the duplicate job may merge a pair whose merge proposal is still pending, made while the policy was `human_approval`. Approving that proposal is then refused with `already_exists`, and it stays listed until a person rejects it.
