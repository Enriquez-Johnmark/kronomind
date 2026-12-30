# Kronomind

Kronomind is a memory layer for AI systems. It stores knowledge extracted from text as entities and facts, records when each fact was true and when the system learned it, and keeps that knowledge correct and tidy over time.

## Language

### Knowledge

**Memory**:
The whole body of knowledge Kronomind holds: entities, facts, sources, and the record of how they changed.
_Avoid_: knowledge base, store (as a noun for the content)

**Namespace**:
A hard partition of memory. Every entity, fact, source, and audit entry belongs to exactly one namespace, and nothing is read or linked across namespaces.
_Avoid_: tenant, scope, project, workspace

**Entity**:
A thing that facts are about, such as a repository, a file, a dependency, a person, or a decision. It has a type and a name.
_Avoid_: node, object, concept

**Entity type**:
The category of an entity, such as `dependency` or `decision`. The set of entity types is defined by a domain.
_Avoid_: label, class, kind

**Fact**:
One claim that relates a subject entity, through a predicate, to an object. The object is either another entity or a literal value. A fact carries its valid time, its recorded time, a confidence, and at least one source.
_Avoid_: edge, triple, relation, memory (for a single item), observation

**Predicate**:
The named relationship a fact asserts, such as `uses_test_framework`. The set of predicates is defined by a domain.
_Avoid_: relation type, edge type, property

**Single-valued predicate**:
A predicate that can have only one value for a subject at any moment, so two different values whose valid times overlap are a conflict. Any other predicate is **multi-valued**.
_Avoid_: functional predicate, exclusive predicate

**Statement**:
The one-sentence, natural-language form of a fact, written so it can be read and searched on its own.
_Avoid_: text, summary, content

**Source**:
The place a fact came from: a note from an agent, a conversation, a file at a given version, a document. Every fact has at least one.
_Avoid_: episode, provenance, origin, reference

**Document version**:
One version of a document, such as a letter or a scanned page, recorded as one source. Every fact taken from it points to that version, so a later version that changes a value is a change to memory, not an edit of the earlier one.
_Avoid_: file (for a document), attachment, upload, revision

**Anchor**:
The part of a source that locates it in a repository at a specific version, so the fact can later be checked against that repository.
_Avoid_: pointer, location

**Confidence**:
How strongly Kronomind believes a fact, from 0 to 1.
_Avoid_: score (reserved for retrieval), certainty, weight

**Domain**:
A field of use, such as software development or legal, that defines its own entity types, predicates, extraction instructions, and correction policy.
_Avoid_: industry, vertical

**Value rule**:
What a predicate accepts as a value: a calendar date, or one of a fixed list. Most predicates have none and accept any value.
_Avoid_: data type, validation

**Domain adapter**:
The module that supplies one domain's definitions to the generic core. Only a domain adapter knows about its domain.
_Avoid_: plugin, industry adapter

### Time

**Valid time**:
The period during which a fact was true in the world, from `valid_from` up to but not including `valid_to`. A missing start means the start is unknown. A missing end means no end is known.
_Avoid_: effective time, event time, business time

**Recorded time**:
The period during which Kronomind held a fact as its belief, from `created_at` up to but not including `invalidated_at`.
_Avoid_: transaction time, system time, ingestion time

**Live fact**:
A fact that has not been invalidated. Kronomind still holds it as a belief, whether it is about the present or the past.
_Avoid_: active fact

**Current fact**:
A live fact whose valid time includes now.
_Avoid_: latest fact, active fact

**Ended fact**:
A live fact whose valid time has an end in the past. It is a current belief about something that used to be true.
_Avoid_: expired fact, old fact

**As-of date**:
A date supplied with a question, asking what was true in the world on that date. It is compared with valid time.
_Avoid_: point in time, historical date

**Known-at date**:
A date supplied with a question, asking what Kronomind believed on that date. It is compared with recorded time.
_Avoid_: as-known-on, system date

### Change

**Invalidation**:
Kronomind withdrawing a fact as a belief by setting `invalidated_at`. The fact stays on record. It is the only change ever made to a recorded fact.
_Avoid_: deletion, expiry, removal

**Supersession**:
The link from an invalidated fact to the fact that replaced it.
_Avoid_: replacement link

**Revision**:
A change to a fact's valid time. The fact is invalidated and superseded by a copy that carries the change.
_Avoid_: update, edit

**Succession**:
The world changed: a fact stopped being true and another became true. The earlier fact is revised to end, and the later fact is recorded.
_Avoid_: update

**Restatement**:
New information that states a live fact again. The fact gains a source, and no second fact is recorded.
_Avoid_: repeat, re-record

**Correction**:
The earlier fact was wrong. It is invalidated and superseded by the right fact.
_Avoid_: fix, update, edit

**Retraction**:
An invalidation with nothing to replace the fact.
_Avoid_: deletion, forget

**Purge**:
The rare, audited removal of the content of a source or fact, or of an entity's name with everything about it, leaving a record that it existed. It exists for legal erasure and for secrets stored by mistake, and is the single exception to keeping everything.
_Avoid_: delete, erase, forget

**Operation**:
One named kind of change to memory, such as a succession or a correction.
_Avoid_: action (reserved for what happened to one item), command

**Change set**:
The changes that one operation makes to memory, applied together or not at all.
_Avoid_: batch, transaction (reserved for the database)

**Audit entry**:
One record of one change to memory: what changed, when, why, and what triggered it.
_Avoid_: log line, event, history row

**Trigger**:
What caused a change: an agent, a person, feedback, or a maintenance job.
_Avoid_: actor, initiator, cause

**Fact history**:
The facts linked to a given fact by supersession, with the audit entries that explain each change. For a single-valued predicate it is every fact recorded for that subject and predicate.
_Avoid_: version history, changelog

### Keeping memory true

**Conflict**:
Two live facts with the same subject and single-valued predicate, and different objects, whose valid times overlap.
_Avoid_: contradiction (use only for the detection technique), clash

**Single-value rule**:
No two live facts for the same subject and single-valued predicate may overlap in valid time.
_Avoid_: uniqueness rule, overlap check

**Self-correction**:
Fixing wrong content: resolving a conflict or acting on feedback by succession, correction, or retraction. It needs new information.
_Avoid_: update handling

**Self-healing**:
Fixing damaged structure on a schedule: merging duplicate entities, repairing links, verifying stale facts, and archiving unused ones. It needs no new information.
_Avoid_: cleanup, garbage collection

**Correction policy**:
A domain's rule for what happens when a conflict is found: resolve it automatically, or propose the change for a person to approve. One predicate may have a different rule from its domain.
_Avoid_: conflict strategy, approval mode, policy (on its own)

**Business policy**:
A company's rule for its customers, such as its refund terms or its warranty. It is something facts are about, and has nothing to do with how memory is corrected.
_Avoid_: policy (on its own), terms (reserved for what a business policy says)

**Commitment**:
Something one person promised another, such as a quote or a call. It is open until it is done or cancelled, and may have a day by which it is due.
_Avoid_: task, to-do, obligation

**Due list**:
The things of one type in a domain that are not finished, with the day each is due. The domain says which type, and what counts as finished.
_Avoid_: reminders, agenda

**Feedback**:
A signal from a user or agent that a recalled fact was wrong or right.
_Avoid_: rating, vote

**Proposal**:
A change to memory held for a person to approve or reject, under the correction policy `human_approval`: the correction, succession or retraction of a stored fact, or an entity merge. Until it is decided, memory is unchanged.
_Avoid_: pending change, suggestion

**Annotation**:
A note linked to one fact that disputes or answers it without changing it: a request to amend the fact, its denial, a statement of disagreement, or a rebuttal. Whoever reads the fact reads its annotations.
_Avoid_: comment, note, amendment (an accepted amendment is a correction)

**Entity resolution**:
Deciding whether a newly mentioned entity is one Kronomind already knows.
_Avoid_: deduplication (reserved for the scheduled merge), entity linking

**Entity merge**:
Recording that two entities are the same thing, so that facts about either are read together. A merge can be undone.
_Avoid_: dedupe, combine

**Stale fact**:
A live fact that may no longer be true because its source has changed or it has not been verified for too long.
_Avoid_: outdated fact, old fact

**Orphaned fact**:
A live fact left without something it depends on, such as a source whose content was purged or an anchor that no longer resolves.
_Avoid_: dangling fact, broken fact

**Archived fact**:
A live fact left out of recall by default because it has not been used. Archiving is part of self-healing, in phase 3.
_Avoid_: hidden fact, forgotten fact

**Verification**:
Checking a fact against its source again. Deterministic checks come first and an LLM is used last.
_Avoid_: validation (reserved for schema checks), re-check

### Using memory

**Remember**:
To take new information, extract entities and facts from it, and record them with their source.
_Avoid_: ingest, save, store, add

**Recall**:
To answer a question with the facts that match it, filtered by time, each with its sources and confidence.
_Avoid_: search, retrieve, query, lookup

**Retrieval lane**:
One of the three ways recall finds candidate facts: by meaning (vector), by words (keyword), or by connection (graph).
_Avoid_: retriever, channel, strategy

**Rank fusion**:
Merging the ranked results of the retrieval lanes into one ranked list.
_Avoid_: reranking, score merging

**Score**:
A fact's rank-fusion result for one recall. It says how well the fact matches the question, not how true it is.
_Avoid_: confidence, relevance

### Who reads memory

**Caller**:
A person or a program that uses memory through the API, having proved who it is. Every read it makes, and every change, is attributed to it.
_Avoid_: user, client, principal, account

**Approver**:
A caller allowed to approve or reject proposals, merge proposals included, through the API, never one its own request made. Set when the caller is created.
_Avoid_: admin, reviewer, moderator

**Access label**:
A mark on a source that limits which callers may see the facts taken from it. A source without one is open to every caller of its namespace. Always the full term, because "label" alone is avoided for entity types.
_Avoid_: label (alone), permission, tag, role, security label

**Visible fact**:
A fact a caller may see: at least one of its sources is open, or carries one of the caller's access labels.
_Avoid_: allowed fact, accessible fact

**Read record**:
One record that a caller read memory: who, when, what kind of read, its outcome, and which facts it returned. A request refused before it read anything, for a token that names no caller, is recorded too, with no caller.
_Avoid_: access log entry, read audit, audit entry (reserved for changes)
