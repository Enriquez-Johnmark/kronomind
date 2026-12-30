# Interfaces

The TypeScript interfaces that `@kronomind/core` owns: the result type, the data types, the storage interface, the LLM and embeddings interfaces, and the fact operations that product 2 will call. The use cases in `@kronomind/graph-rag` are at the end.

Nothing here is implemented. The code blocks are the shapes the design commits to. They were type-checked together on 2026-11-13 with TypeScript 7.0.2 and Zod 4.6.7 under the project's strict compiler flags, as hand-written declarations. In the code, each data type will be derived from a Zod schema and will have the shape shown here.

Terms in bold are defined in [`GLOSSARY.md`](../../GLOSSARY.md). The tables behind the storage interface are in [`SCHEMA.md`](SCHEMA.md). Each section says which phase first needs it. Phase 2 and 3 operations are designed now because product 2 depends on them, and are built in their phase.

## Result and errors

Every fallible operation returns a `Result`. Expected failures are values, not exceptions.

```ts
export type Result<T, E = KronomindError> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: E };

/** The one shared list of error codes. */
export const ERROR_CODES = [
  'invalid_input', // the input failed its schema, or names a type or predicate the domain does not have
  'not_found', // a fact, entity, source or merge does not exist in the namespace
  'already_invalidated', // the fact is no longer live
  'already_exists', // an entity with that name and type, or a row with that identifier, exists
  'conflict', // a live fact for the same subject and single-valued predicate overlaps in valid time
  'forbidden', // the caller may not do this: only an approver decides a proposal, never its own (ADR 0042)
  'embedding_model_mismatch', // the embedder differs from the one the database was built with
  'storage_failed', // the database could not complete the operation
  'llm_failed', // the LLM call failed or returned output that did not match the schema
  'embedding_failed', // the embedder could not produce vectors
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

export type KronomindError = {
  readonly code: ErrorCode;
  /** Written for the caller: what went wrong and, where possible, what to do next. */
  readonly message: string;
  /** For `conflict` and `already_invalidated`: the facts in the way, or the superseding fact. */
  readonly relatedFactIds: readonly FactId[];
  readonly cause?: unknown;
};
```

A code is added to the list only when a caller would act differently on it. Each code has one meaning.

## Data types

Absent values are `null`, not optional properties, so that a stored row and its type have the same shape.

```ts
/** UTC, fixed width: YYYY-MM-DDTHH:MM:SS.sssZ. Produced only by `toTimestamp` in core. */
export type Timestamp = string & { readonly __brand: 'Timestamp' };

export type Namespace = string;
export type EntityId = string;
export type FactId = string;
export type SourceId = string;

export type Entity = {
  readonly id: EntityId;
  readonly namespace: Namespace;
  readonly type: string;
  readonly name: string;
  readonly createdAt: Timestamp;
};

export type FactObject =
  | { readonly kind: 'entity'; readonly entityId: EntityId }
  /** FL-099, ADR 0028: `unit` is the value's unit, such as a UCUM code; absent when it has none. */
  | { readonly kind: 'value'; readonly value: string; readonly unit?: string };

export type Fact = {
  readonly id: FactId;
  readonly namespace: Namespace;
  readonly subjectEntityId: EntityId;
  readonly predicate: string;
  readonly object: FactObject;
  readonly statement: string;
  readonly confidence: number;
  readonly validFrom: Timestamp | null;
  readonly validTo: Timestamp | null;
  readonly createdAt: Timestamp;
  readonly invalidatedAt: Timestamp | null;
  readonly supersededByFactId: FactId | null;
  /** Phase 2. When the text was purged and replaced by the marker '[purged]' (ADR 0012), or null. */
  readonly purgedAt: Timestamp | null;
};

export type Source = {
  readonly id: SourceId;
  readonly namespace: Namespace;
  readonly kind: string;
  readonly locator: string | null;
  readonly version: string | null;
  readonly content: string | null;
  readonly contentHash: string | null;
  readonly observedAt: Timestamp;
  readonly createdAt: Timestamp;
  /** Phase 2. When the content and locator were purged (ADR 0012), or null. */
  readonly purgedAt: Timestamp | null;
  /** Phase 4 (FL-108, ADR 0031). Who may read the source, such as 'ward:a', or null when every caller of the namespace may. Kept through a purge. */
  readonly accessLabel: AccessLabel | null;
};

/** Phase 4 (ADR 0031). A short, non-empty text naming who may read a source. */
export type AccessLabel = string;

/**
 * Phase 4 (FL-108, ADR 0031). What a read may return: the access labels of the caller it is
 * for, or null for a read with no caller, which has no access filter. A fact is visible when at
 * least one of its sources has no label or one of these; `canReadSource` and `canReadFact`
 * in core are the rule, and the SQLite store writes the same rule once, in `ACCESS_PREDICATE`.
 */
export type ReadAccess = readonly AccessLabel[] | null;

/**
 * Phase 4 (FL-109, ADR 0032). One read by a caller of the API, or one refused request. It holds
 * identifiers and fixed words only. A refused request has no caller, the outcome 'unauthorized'
 * and no facts; every other read has a caller.
 */
export type ReadRecord = {
  readonly id: string;
  readonly namespace: Namespace;
  readonly callerId: string | null;
  readonly readAt: Timestamp;
  /** 'record_fact' from FL-114: the facts a recording answers with. */
  readonly kind: 'recall' | 'fact_history' | 'list_proposals' | 'record_fact' | 'refused';
  /** 'ok', the code of the error the read answered, or 'unauthorized' for a refused request. */
  readonly outcome: 'ok' | 'unauthorized' | ErrorCode;
  readonly factIds: readonly FactId[];
};

export type Trigger = 'agent' | 'person' | 'feedback' | 'maintenance';

/** Phase 3. How often recall has returned a fact, and when last. Bookkeeping, not memory. */
export type FactUsage = {
  readonly factId: FactId;
  readonly lastRecalledAt: Timestamp;
  readonly recallCount: number;
};

/** Phase 3. That one entity is the same thing as another. Reads resolve `fromEntityId` to `intoEntityId` while `undoneAt` is null. */
export type EntityMerge = {
  readonly id: string;
  readonly namespace: Namespace;
  readonly fromEntityId: EntityId;
  readonly intoEntityId: EntityId;
  readonly mergedAt: Timestamp;
  readonly undoneAt: Timestamp | null;
};

/**
 * EPIC-15, ADR 0030. A person or a program that uses memory through the API, in one namespace,
 * with the access labels it was created with (ADR 0031) and, if so, as an approver (ADR 0042).
 * Never edited; revoking records when.
 */
export type Caller = {
  readonly id: string;
  readonly namespace: Namespace;
  readonly name: string;
  readonly accessLabels: readonly string[];
  /** EPIC-11, ADR 0042. May approve or reject proposals through the API, never its own. */
  readonly canApprove: boolean;
  readonly createdAt: Timestamp;
  readonly revokedAt: Timestamp | null;
};

/** EPIC-15. One token of a caller, kept only as the SHA-256 digest of the token. */
export type CallerToken = {
  readonly id: string;
  readonly callerId: string;
  readonly namespace: Namespace;
  readonly digest: string;
  readonly createdAt: Timestamp;
  readonly revokedAt: Timestamp | null;
};

/**
 * Phase 2 (FL-043). A succession, a correction or, from FL-095, a retraction held for a person to decide. It holds the
 * input of the operation it would run, not a built change set (ADR 0009), and changes no fact
 * until it is approved.
 */
export type ProposedChange = {
  readonly id: string;
  readonly namespace: Namespace;
  /** The fact it would end or invalidate, in the same namespace. */
  readonly storedFactId: FactId;
  readonly supersession:
    | { readonly kind: 'succession'; readonly changedAt: Timestamp }
    | { readonly kind: 'correction' }
    | { readonly kind: 'retraction' };
  /**
   * The fact to put in its place, with the entities it introduces: always for a correction, never
   * for a retraction, and null for a succession that ends the fact with nothing after it (FL-095).
   */
  readonly newFact: FactDraft | null;
  /** The source that explains it, recorded when the proposal is stored. */
  readonly sourceId: SourceId;
  /** The reason code the change is recorded with when it is approved. */
  readonly reasonCode: ReasonCode;
  readonly proposedAt: Timestamp;
  readonly state: 'pending' | 'approved' | 'rejected';
  readonly decidedAt: Timestamp | null;
};

/** Phase 2. That someone found a recalled fact right, wrong or out of date. Changes no fact. */
export type Feedback = {
  readonly id: string;
  readonly namespace: Namespace;
  readonly factId: FactId;
  readonly signal: 'right' | 'wrong' | 'outdated';
  readonly trigger: Trigger;
  /** The source that holds what was said, if anything was. */
  readonly sourceId: SourceId | null;
  readonly recordedAt: Timestamp;
};

/** Phase 3. The outcome of checking a fact against its source. Changes no fact (FL-049). */
export type FactVerification = {
  readonly id: string;
  readonly namespace: Namespace;
  readonly factId: FactId;
  readonly outcome: 'confirmed' | 'contradicted' | 'source_missing' | 'inconclusive';
  readonly method: 'deterministic' | 'llm';
  readonly verifiedAt: Timestamp;
};

/** What was being done. Phases 2 and 3 add 'merge', 'verification', 'feedback' and 'purge'. */
export type Operation =
  | 'remember'
  | 'revision'
  | 'succession'
  | 'correction'
  | 'retraction'
  | 'confidence_adjustment'
  | 'feedback'
  | 'purge'
  | 'merge'
  | 'verification'
  | 'archive'
  | 'proposal';

/** Why, from a fixed list, so that the audit log holds no free text. Later phases add codes. */
export type ReasonCode =
  | 'stated'
  | 'restated'
  | 'reported_wrong'
  | 'reported_ended'
  | 'period_corrected'
  | 'feedback_given'
  | 'erasure_requested'
  | 'secret_stored'
  | 'same_entity'
  | 'verification_due'
  | 'anchor_moved'
  | 'unused'
  | 'requested'
  | 'source_changed'
  | 'verification_failed'
  | 'judged_ended'
  | 'judged_wrong'
  | 'feedback_right'
  | 'feedback_wrong'
  | 'feedback_outdated';

export type AuditAction =
  | 'entity.created'
  | 'source.recorded'
  | 'fact.recorded'
  | 'fact.source_attached'
  | 'fact.invalidated'
  | 'fact.confidence_adjusted'
  | 'feedback.recorded'
  | 'source.purged'
  | 'fact.purged'
  | 'entity.purged'
  | 'entity.merged'
  | 'entity.merge_undone'
  | 'fact.verified'
  | 'fact.archived'
  | 'fact.unarchived'
  | 'proposal.recorded'
  | 'proposal.approved'
  | 'proposal.rejected';

export type AuditEntry = {
  readonly id: number;
  readonly namespace: Namespace;
  readonly operationId: string;
  readonly operation: Operation;
  readonly action: AuditAction;
  readonly targetKind: 'entity' | 'source' | 'fact' | 'feedback' | 'proposal';
  readonly targetId: string;
  readonly trigger: Trigger;
  /** ADR 0038. The caller of the change set this entry belongs to, or null for none. */
  readonly callerId: string | null;
  readonly reasonCode: ReasonCode;
  /** The source that explains the change. Its content is the free-text explanation. */
  readonly sourceId: SourceId | null;
  /** Identifiers and numbers only. */
  readonly detail: Readonly<Record<string, string | number | null>> | null;
  readonly occurredAt: Timestamp;
};

/** Together these are the whole of time handling at read time. */
export type TimeFilter = {
  /** The as-of date: what was true in the world then. */
  readonly validAt: Timestamp;
  /** The known-at date: what Kronomind believed then. */
  readonly knownAt: Timestamp;
};
```

Two points that are easy to miss:

- **The audit log explains a change by pointing at a source.** When an agent says "this is wrong because we moved to Vitest", that sentence is stored as the content of a source, and the audit entry carries `reasonCode: 'reported_wrong'` and that source's identifier. A later **purge** can then remove the sentence without changing the log.
- **`detail` is fixed per action.** For `fact.invalidated` it is `{ supersededByFactId }`. For `fact.recorded` it is `{ revisesFactId }` when the fact is a copy made by a revision, and `null` otherwise. For `fact.source_attached` it is `{ sourceId }`. For `fact.confidence_adjusted` it is `{ previousConfidence, confidence }`. For `feedback.recorded`, whose target kind is `feedback`, it is `{ factId }`. For `entity.created` and `source.recorded` it is `null`.
- **`Operation` is what was being done; `AuditAction` is what happened to one row.** A **succession** is one operation with three actions: a fact recorded, a fact invalidated, a fact recorded.

## Storage

First needed in phase 1. One interface, because the first thing every write needs is to be atomic across facts, sources, embeddings and audit entries.

```ts
export interface MemoryStore {
  /** Applies every change or none, checks the single-value rule, and writes one audit entry per change. */
  commit(changeSet: ChangeSet): Promise<Result<CommitReceipt>>;

  /** Entities with this name, by exact match on the normalised name. One type, or every type. */
  findEntities(query: {
    readonly namespace: Namespace;
    readonly name: string;
    readonly type: string | null;
  }): Promise<Result<readonly Entity[]>>;

  /** One fact by identifier, or null when it is not in the namespace or not visible to the caller. */
  getFact(query: {
    readonly namespace: Namespace;
    readonly factId: FactId;
    readonly access: ReadAccess;
  }): Promise<Result<FactWithSources | null>>;

  /**
   * Lists facts by structure, newest first. Serves conflict candidates, the graph lane and
   * fact history. Every filter that is given must match.
   */
  listFacts(query: {
    readonly namespace: Namespace;
    readonly subjectEntityId: EntityId | null;
    readonly predicate: string | null;
    /** Facts whose subject or object is any of these entities. */
    readonly touchingEntityIds: readonly EntityId[] | null;
    /** Facts that this fact superseded. */
    readonly supersededByFactId: FactId | null;
    /** A time filter; 'live' for every live fact at any valid time; 'all' for every row, invalidated ones included. */
    readonly time: TimeFilter | 'live' | 'all';
    readonly limit: number;
    /** Phase 3. Leave out archived facts, before the limit. For a question about now (FL-073). */
    readonly excludeArchived?: boolean;
    /** Phase 4 (FL-108). The caller's access labels, or null for no caller. Applied with the time filter, before the limit. */
    readonly access: ReadAccess;
  }): Promise<Result<readonly FactWithSources[]>>;

  /** Vector lane. Nearest first. The time filter is applied before the limit. */
  searchFactsByVector(query: {
    readonly namespace: Namespace;
    readonly vector: Float32Array;
    readonly time: TimeFilter;
    readonly limit: number;
    /** Phase 3. Leave out archived facts, before the limit. For a question about now (FL-073). */
    readonly excludeArchived?: boolean;
    /** Phase 4 (FL-108). The caller's access labels, or null for no caller. Applied with the time filter, before the limit. */
    readonly access: ReadAccess;
  }): Promise<Result<readonly FactWithSources[]>>;

  /** Keyword lane. Best match first. The time filter is applied before the limit. */
  searchFactsByKeyword(query: {
    readonly namespace: Namespace;
    readonly text: string;
    readonly time: TimeFilter;
    readonly limit: number;
    /** Phase 3. Leave out archived facts, before the limit. For a question about now (FL-073). */
    readonly excludeArchived?: boolean;
    /** Phase 4 (FL-108). The caller's access labels, or null for no caller. Applied with the time filter, before the limit. */
    readonly access: ReadAccess;
  }): Promise<Result<readonly FactWithSources[]>>;

  /** One source by identifier. Fact history uses it to show the explanation of a change. */
  getSource(query: { readonly namespace: Namespace; readonly sourceId: SourceId }): Promise<Result<Source | null>>;

  listAuditEntries(query: {
    readonly namespace: Namespace;
    readonly targetKind: AuditEntry['targetKind'];
    readonly targetId: string;
  }): Promise<Result<readonly AuditEntry[]>>;

  /** Phase 2, for purge. Every fact, live or not, linked to any of the sources, oldest first. */
  listFactsOfSources(query: {
    readonly namespace: Namespace;
    readonly sourceIds: readonly SourceId[];
  }): Promise<Result<readonly FactWithSources[]>>;

  /** Phase 2, for purge. The sources whose content has this hash, oldest first. */
  findSourcesByContentHash(query: {
    readonly namespace: Namespace;
    readonly contentHash: string;
  }): Promise<Result<readonly Source[]>>;

  /**
   * FL-154, ADR 0049, for the purge of an entity. Every row that is not purged and whose text holds
   * one of the names, as whole words, whatever the case and the spacing: an entity's name, a fact's
   * statement or value, a source's content or locator, and a proposal's new fact and the names of the
   * entities it would create. `NameMentions` is these four lists.
   */
  findNameMentions(query: {
    readonly namespace: Namespace;
    readonly names: readonly string[];
  }): Promise<Result<NameMentions>>;

  /**
   * Phase 3. Records that recall returned these facts: for each, the time and a count raised
   * by one, in one write. Outside `commit`, with no audit entry: usage is bookkeeping, not
   * memory. A fact missing from the namespace is skipped. The first write of a namespace
   * records when its usage tracking began.
   */
  recordFactUsage(usage: {
    readonly namespace: Namespace;
    readonly factIds: readonly FactId[];
    readonly recalledAt: Timestamp;
  }): Promise<Result<null>>;

  /**
   * EPIC-15, ADR 0030. Creates a caller with its first token, outside `commit`: callers are not
   * memory. `already_exists` when an identifier or the digest is taken; `invalid_input` when the
   * token is not the caller's or not in its namespace.
   */
  createCaller(input: { readonly caller: Caller; readonly token: CallerToken }): Promise<Result<null>>;

  /**
   * EPIC-15. Adds a token to a live caller. `not_found` for no such caller in the namespace,
   * `already_invalidated` for a revoked one, `already_exists` for a taken identifier or digest.
   */
  addCallerToken(token: CallerToken): Promise<Result<null>>;

  /** EPIC-15. Revokes a caller and so all its tokens, once. `not_found`, or `already_invalidated` when already revoked. */
  revokeCaller(input: {
    readonly namespace: Namespace;
    readonly callerId: string;
    readonly revokedAt: Timestamp;
  }): Promise<Result<null>>;

  /** EPIC-15. Revokes one token, once. `not_found`, or `already_invalidated` when already revoked. */
  revokeCallerToken(input: {
    readonly namespace: Namespace;
    readonly tokenId: string;
    readonly revokedAt: Timestamp;
  }): Promise<Result<null>>;

  /** EPIC-15. Every caller of a namespace with its tokens, oldest first; a token by identifier and dates, never its digest. */
  listCallers(query: { readonly namespace: Namespace }): Promise<
    Result<
      readonly {
        readonly caller: Caller;
        readonly tokens: readonly {
          readonly id: string;
          readonly createdAt: Timestamp;
          readonly revokedAt: Timestamp | null;
        }[];
      }[]
    >
  >;

  /** EPIC-15. The caller a token digest belongs to, or null when none does or either is revoked. */
  findCallerByTokenDigest(query: { readonly namespace: Namespace; readonly digest: string }): Promise<Result<Caller | null>>;

  /**
   * Phase 4 (FL-109, ADR 0032). Records one read by a caller, or one refused request, outside
   * `commit`. `invalid_input` for a record that breaks its schema, `already_exists` for a taken
   * identifier, `not_found` for a caller not in the namespace.
   */
  recordRead(record: ReadRecord): Promise<Result<null>>;

  /** Phase 4 (FL-109). The read records of a namespace, newest first: by caller, by a fact returned, or in a half-open period of reading, each filter when given. */
  listReadRecords(query: {
    readonly namespace: Namespace;
    readonly callerId: string | null;
    readonly factId: FactId | null;
    readonly readFrom: Timestamp | null;
    readonly readUntil: Timestamp | null;
    readonly limit: number;
  }): Promise<Result<readonly ReadRecord[]>>;

  /** Phase 3. When recall last returned a fact and how often, or null when it never did. */
  getFactUsage(query: { readonly namespace: Namespace; readonly factId: FactId }): Promise<Result<FactUsage | null>>;

  /** Phase 3. When usage tracking began in a namespace: its first usage write, or null before it. */
  getUsageTrackingStart(query: { readonly namespace: Namespace }): Promise<Result<Timestamp | null>>;

  /** Phase 3. Every merge of the namespace, undone ones included, in the order they were made. */
  listEntityMerges(query: { readonly namespace: Namespace }): Promise<Result<readonly EntityMerge[]>>;

  /** Phase 2. The feedback on one fact, in the order it was given. */
  listFeedback(query: { readonly namespace: Namespace; readonly factId: FactId }): Promise<Result<readonly Feedback[]>>;

  /**
   * Phase 3. The entities of a namespace as stored, merged ones included, in the order of their
   * identifiers: those after `afterEntityId`, or from the first when it is null, up to `limit`.
   */
  listEntities(query: { readonly namespace: Namespace; readonly afterEntityId: EntityId | null; readonly limit: number }): Promise<Result<readonly Entity[]>>;

  /**
   * Phase 3. Current facts at `currentAt`, not archived, recorded before `unusedSince` and not
   * recalled since then, oldest first. Empty until usage tracking began on or before
   * `unusedSince`, so that a fact is never taken as unused before its usage was counted (FL-073).
   */
  listUnusedFacts(query: { readonly namespace: Namespace; readonly currentAt: Timestamp; readonly unusedSince: Timestamp; readonly limit: number }): Promise<Result<readonly FactWithSources[]>>;

  /** Phase 3. The verifications of one fact, in the order they were recorded. */
  listVerifications(query: { readonly namespace: Namespace; readonly factId: FactId }): Promise<Result<readonly FactVerification[]>>;

  /**
   * Phase 3. Current facts at `currentAt` whose latest verification, or recording if none, is
   * before `notVerifiedSince`, least recently verified first; with `confidenceBelow`, also
   * current facts whose latest confidence is below it.
   */
  listStaleFacts(query: {
    readonly namespace: Namespace;
    readonly currentAt: Timestamp;
    readonly notVerifiedSince: Timestamp;
    readonly confidenceBelow: number | null;
    readonly limit: number;
  }): Promise<Result<readonly FactWithSources[]>>;

  /** Phase 3. Live facts whose every source is purged, or whose latest verification is `source_missing`, oldest first. */
  listOrphanedFacts(query: { readonly namespace: Namespace; readonly limit: number }): Promise<Result<readonly FactWithSources[]>>;

  /**
   * Phase 2 (FL-043). The pending proposals of a namespace, oldest first, each with the stored
   * fact it would change. For a caller (FL-108), only those whose stored fact is visible and
   * whose own source, which holds the new statement, can be read.
   */
  listPendingProposals(query: {
    readonly namespace: Namespace;
    readonly access: ReadAccess;
  }): Promise<Result<readonly { readonly proposal: ProposedChange; readonly storedFact: FactWithSources }[]>>;

  /**
   * FL-140. Every proposal of one stored fact, in any state, oldest first. Fact history reads
   * their audit entries, so that it names the caller each proposal was made for and the one
   * who decided it. It holds no access check: the history shows only those entries, and reads
   * each one's explanation with the caller's access.
   */
  listProposalsOfFact(query: {
    readonly namespace: Namespace;
    readonly factId: FactId;
  }): Promise<Result<readonly ProposedChange[]>>;

  close(): Promise<void>;
}

export type FactWithSources = {
  readonly fact: Fact;
  readonly subject: Entity;
  readonly objectEntity: Entity | null;
  readonly sources: readonly Source[];
  /** FL-115, ADR 0036. Every annotation of the fact, oldest first, with the source that holds its text. */
  readonly annotations: readonly { readonly annotation: Annotation; readonly source: Source }[];
  /** Phase 3. Since when the fact is an archived fact, or null when it is not (FL-065). */
  readonly archivedAt: Timestamp | null;
};

/**
 * FL-115, ADR 0036. A note linked to one fact that disputes or answers it without changing it.
 * Its text is the content of its own source, which carries no access label; it is never updated
 * or deleted, and a purge of its source leaves it with the marker.
 */
export type Annotation = {
  readonly id: string;
  readonly namespace: Namespace;
  readonly factId: FactId;
  readonly kind: 'amendment_request' | 'amendment_denial' | 'statement_of_disagreement' | 'rebuttal';
  readonly sourceId: SourceId;
  readonly createdAt: Timestamp;
};

export type ChangeSet = {
  readonly namespace: Namespace;
  /** Shared by every audit entry this commit writes. */
  readonly operationId: string;
  readonly operation: Operation;
  readonly trigger: Trigger;
  /** ADR 0038. The caller the operation ran for, or null for none. It must be a caller of the namespace. */
  readonly callerId: string | null;
  readonly reasonCode: ReasonCode;
  /** The source that explains the change. It may be recorded in this same change set. */
  readonly explainedBySourceId: SourceId | null;
  readonly occurredAt: Timestamp;
  readonly changes: readonly Change[];
};

export type Change =
  | { readonly kind: 'create_entity'; readonly entity: Entity }
  | { readonly kind: 'record_source'; readonly source: Source }
  | {
      readonly kind: 'record_fact';
      readonly fact: Fact;
      /** At least one. Sources recorded earlier in the same change set may be used. */
      readonly sourceIds: readonly [SourceId, ...SourceId[]];
      /** A new vector, or the vector of the fact this one revises. */
      readonly embedding: Float32Array | { readonly copyFromFactId: FactId };
      /** Whether the single-value rule applies. Set by core from the domain's predicate. */
      readonly singleValued: boolean;
    }
  | { readonly kind: 'attach_source'; readonly factId: FactId; readonly sourceId: SourceId }
  | { readonly kind: 'invalidate_fact'; readonly factId: FactId; readonly supersededByFactId: FactId | null }
  /** Phase 2. The new confidence, from the change set's `occurredAt`. The fact row is not changed. */
  | { readonly kind: 'adjust_confidence'; readonly factId: FactId; readonly confidence: number }
  /** Phase 2. Changes no fact. The fact may be invalidated. */
  | { readonly kind: 'record_feedback'; readonly feedback: Feedback }
  /** Phase 2. Replaces a fact's text, a source's content and locator (ADR 0012), or an entity's name (ADR 0049). */
  | {
      readonly kind: 'purge_content';
      readonly targetKind: 'source' | 'fact' | 'entity';
      readonly targetId: string;
    }
  /** Phase 3. Records that one entity is the same as another; no entity or fact is rewritten. */
  | {
      readonly kind: 'merge_entities';
      readonly merge: EntityMerge;
      /** The domain's single-valued predicates, set by core, for the refusal of a conflicting merge. */
      readonly singleValuedPredicates: readonly string[];
    }
  /** Phase 3. Withdraws a merge: sets its `undoneAt`, once. */
  | { readonly kind: 'undo_entity_merge'; readonly mergeId: string; readonly fromEntityId: EntityId }
  /** Phase 3. Appends a verification. Changes no fact. The fact must be live. */
  | { readonly kind: 'record_verification'; readonly verification: FactVerification }
  /** Phase 3. Marks a live fact as archived, from the change set's `occurredAt`. The fact row is not changed. */
  | { readonly kind: 'archive_fact'; readonly archiveId: string; readonly factId: FactId }
  /** Phase 3. Ends the archiving of a fact. */
  | { readonly kind: 'unarchive_fact'; readonly factId: FactId }
  /** Phase 2 (FL-043). Stores a pending proposal. Changes no fact. */
  | { readonly kind: 'record_proposal'; readonly proposal: ProposedChange }
  /** FL-117, ADR 0037. Stores a pending merge proposal; both entities must exist. Audit action `proposal.recorded`. */
  | { readonly kind: 'record_merge_proposal'; readonly proposal: EntityMergeProposal }
  /** FL-117. Decides a pending merge proposal once; approval is committed with its `merge_entities`. */
  | { readonly kind: 'decide_merge_proposal'; readonly proposalId: string; readonly decision: 'approved' | 'rejected' }
  /** FL-115. Links an annotation to a fact; its fact and its source must exist. Audit action `fact.annotated` on the fact, detail `{ annotationId }`. */
  | { readonly kind: 'record_annotation'; readonly annotation: Annotation }
  /** Phase 2 (FL-043). Decides a pending proposal, once, at the change set's `occurredAt`. */
  | { readonly kind: 'decide_proposal'; readonly proposalId: string; readonly decision: 'approved' | 'rejected' };

export type CommitReceipt = {
  readonly operationId: string;
  readonly auditEntryCount: number;
};
```

### What a caller must know beyond the signatures

- **`commit` is the only way to write.** There is no method that writes a fact without an audit entry, so the rule "every change is recorded" cannot be skipped by accident.
- **All or nothing.** Changes apply in order inside one transaction. Any failure leaves memory as it was.
- **The single-value rule is checked inside the transaction.** After applying the changes, for every fact recorded with `singleValued: true`, the store looks for another live fact with the same subject and predicate whose valid period overlaps it. A missing bound counts as open. If one exists the commit fails with `conflict` and names the facts. The check is in the store, not before it, because two server processes can share one database file: a check made before the commit could pass in both.
- **Reads never write.** Recall does not update a counter or a timestamp. From phase 3, how often a fact is recalled is recorded by the caller after the read, in a usage table outside `commit` and with no audit entry: usage counts are bookkeeping, not memory. The store's `recordFactUsage` writes it, in one batched statement, skipping facts outside the namespace; `getFactUsage` and `getUsageTrackingStart` read it. Only the `recall` tool calls `recordFactUsage`, after its result is produced and without waiting; a failure is logged and dropped (FL-055).
- **A caller reads only what its access allows** (phase 4, FL-108, [ADR 0031](adr/0031-access-labels-sit-on-sources-and-facts-inherit-them.md), [ADR 0034](adr/0034-what-a-caller-sees-of-a-fact-it-may-read.md)). Each read that returns facts takes `access` and applies it in the same query as the time filter, so a lane's limit counts only visible facts. A visible fact comes with only the sources the caller may read. `access: null` means a read with no caller, which reads everything: the MCP server over stdio, maintenance, and the commands a person runs. A use case that reads for a caller then records the read with `recordRead`, and answers only once it is recorded ([ADR 0035](adr/0035-a-read-is-answered-only-once-it-is-recorded.md)). Writes are not filtered: an operation that changes a fact, and the search for conflict candidates, read every fact, because the single-value rule holds over all of them.
- **The store decides nothing else.** It does not judge conflicts, choose what to invalidate, or call an LLM. It enforces the rules in [`SCHEMA.md`](SCHEMA.md).
- **Entity identifiers are resolved through merges by the store.** From phase 3, a query for an entity also matches facts recorded against entities merged into it, and `subject` and `objectEntity` in results are the entity that the others were merged into. In phases 1 and 2 there are no merges, and the read methods do not change shape when they arrive.
- **Methods return promises** although SQLite is synchronous, because Postgres is not. The consequence is one coarse `commit` instead of a transaction handle, since a SQLite transaction cannot stay open across an `await`.

Callers build the identifiers and timestamps in a change set. `core` takes a clock and an identifier generator as arguments, so tests are deterministic.

### Errors from `commit`

| Code | When |
|---|---|
| `invalid_input` | The change set fails its schema: a reversed valid period, a fact with no source, a namespace that differs from the change set's |
| `not_found` | A fact to invalidate or attach to, an entity a fact refers to, or a source, does not exist in the namespace |
| `already_invalidated` | A fact to invalidate or attach a source to is no longer live. `relatedFactIds` holds the fact that superseded it, if any |
| `already_exists` | An entity with the same type and normalised name exists, or an identifier is already used. The caller reads the existing entity with `findEntities` and tries again |
| `conflict` | The single-value rule. `relatedFactIds` holds the overlapping facts |
| `embedding_model_mismatch` | A vector's size or model differs from the database's |
| `storage_failed` | Anything else the database reports |

Read methods return only `invalid_input` and `storage_failed`. A read that finds nothing returns an empty list or `null`, not `not_found`.

## LLM client

First needed in phase 1, for extraction.

```ts
/** Phase 1 uses 'extraction'. Phase 2 adds conflict detection, phase 3 verification and entity matching (FL-064). */
export type LlmTask = 'extraction' | 'conflict_detection' | 'verification' | 'entity_matching';

export interface LlmClient {
  /** Asks for one object that matches the schema. */
  generateObject<T>(request: {
    /** Lets the composition root choose a model per task. */
    readonly task: LlmTask;
    /** The stable part of the prompt. Implementations may cache it. */
    readonly instructions: string;
    /** The part that changes with every call. */
    readonly input: string;
    readonly schema: z.ZodType<T>;
  }): Promise<Result<T>>;
}
```

One method, because structured output from a schema is the only thing extraction, conflict detection and verification need. An implementation validates the response against the schema and returns `llm_failed` if it does not match. The split between `instructions` and `input` exists so the Anthropic implementation can use prompt caching without the interface naming it.

## Embedder

First needed in phase 1.

```ts
export interface Embedder {
  /** Stored with every vector, so a change of model is detected. */
  readonly model: string;
  readonly dimensions: number;

  /** Some models embed stored text and questions differently, so the caller says which it is. */
  embed(texts: readonly string[], purpose: 'statement' | 'question'): Promise<Result<readonly Float32Array[]>>;
}
```

## Domain

First needed in phase 1, as data. A domain is a typed object, not a class.

```ts
export type PredicateDefinition = {
  readonly name: string;
  readonly description: string;
  /** A single-valued predicate has one value per subject at any moment. */
  readonly cardinality: 'single' | 'multi';
  /** Phase 6 (FL-146, ADR 0046). The correction policy of this predicate's facts, where it is not the domain's. */
  readonly correctionPolicy?: 'automatic' | 'human_approval';
  /** Phase 6 (FL-156, ADR 0050). What the object must be. Left out, any object is accepted. */
  readonly valueRule?:
    | { readonly kind: 'calendar_date' }
    | { readonly kind: 'one_of'; readonly values: readonly string[] };
};

export type Domain = {
  readonly name: string;
  readonly entityTypes: readonly string[];
  readonly predicates: readonly PredicateDefinition[];
  readonly extractionInstructions: string;
  /** What applies to a predicate that names no policy of its own, and to every entity merge. */
  readonly correctionPolicy: 'automatic' | 'human_approval';
  /** Phase 6 (FL-158). Whether two entities of different types are never the same, though their names are equal. */
  readonly keepsEntityTypesApart?: boolean;
  /** Phase 6 (FL-159, ADR 0051). What can be due, and when it is finished. Left out, nothing is ever due. */
  readonly dueList?: {
    readonly entityType: string;
    /** Single-valued, with the value rule `calendar_date`. */
    readonly datePredicate: string;
    /** Single-valued, with a value rule `one_of` that holds every finished state. */
    readonly statePredicate: string;
    readonly finishedStates: readonly string[];
  };
};

/** Which policy applies to the facts of a predicate: its own where it names one, the domain's otherwise. */
export declare function chooseCorrectionPolicy(domain: Domain, predicateName: string): 'automatic' | 'human_approval';
```

A predicate's **value rule** is checked by one function, `findValueProblem`, on every write ([ADR 0050](adr/0050-a-predicate-may-say-which-values-it-takes.md)): `recordFacts`, `invalidateFact`, `endFact` and `proposeChange` answer `invalid_input` for a draft that breaks it, and so do `recordStructuredFacts` and `changeFact`; `remember` skips that one fact. `calendar_date` takes a day that exists, written `2026-03-15`; `one_of` takes a value of its list, letter for letter. An entity and a value with a unit break every rule. The extraction instructions say the rule on the predicate's own line. Facts already stored are not checked again.

A domain that **keeps its entity types apart** changes two things: entity resolution uses an entity only when its type is the one mentioned, and the duplicate job never compares two types. `listUnfinishedEntities` reads the **due list** for both the `listDue` use case and the late report of maintenance.

There is one domain at first, software development, defined in `@kronomind/graph-rag`. It moves to its own adapter package in phase 4.

Wherever this document says what happens under a correction policy, it means the policy `chooseCorrectionPolicy` gives for the predicate of the stored fact. An entity merge alone follows the domain's ([ADR 0046](adr/0046-a-predicate-may-override-its-domains-correction-policy.md)).

## Fact operations

These functions live in `@kronomind/core`, one per file. Each validates its input, builds one `ChangeSet` and commits it. They are the operations product 2 calls; it never writes to storage directly.

```ts
export type OperationDeps = {
  readonly store: MemoryStore;
  readonly embedder: Embedder;
  readonly domain: Domain;
  readonly now: () => Timestamp;
  readonly newId: () => string;
  /**
   * Phase 4 (ADR 0030, 0035). The caller the operation runs for, or null for none. The reads that
   * answer a caller filter by its access labels (FL-108) and record what it read (FL-109).
   */
  readonly caller: Caller | null;
};

/** Who is making the change and why. Copied into every audit entry. */
export type ChangeContext = {
  readonly namespace: Namespace;
  readonly trigger: Trigger;
  readonly reasonCode: ReasonCode;
};

/** A source not yet recorded. The operation gives it an identifier and a hash. */
export type NewSource = {
  readonly kind: string;
  readonly locator: string | null;
  readonly version: string | null;
  readonly content: string | null;
  readonly observedAt: Timestamp;
  /** Phase 4 (FL-108). Who may read it. Left out, the source is open. */
  readonly accessLabel?: AccessLabel;
};

export type NewEntity = { readonly id: EntityId; readonly type: string; readonly name: string };

export type NewFact = {
  /** An existing entity, or one of the new entities given with it. */
  readonly subjectEntityId: EntityId;
  readonly predicate: string;
  readonly object: FactObject;
  readonly statement: string;
  readonly confidence: number;
  readonly validFrom: Timestamp | null;
  readonly validTo: Timestamp | null;
};

/** A fact with the entities it introduces. */
export type FactDraft = { readonly fact: NewFact; readonly newEntities: readonly NewEntity[] };
```

| Operation | Phase | What it does |
|---|---|---|
| `recordFacts` | 1 | Records a source, new entities and facts, and attaches the source to facts it restates |
| `invalidateFact` | 1 | **Retraction**, or **correction** when a replacement is given |
| `endFact` | 1 | **Revision** that ends a fact, or **succession** when a successor is given |
| `findConflictCandidates` | 1 | Lists the live facts a new fact could conflict with or restate |
| `reviseValidTime` | 2 | **Revision** of one or more facts' valid periods in one commit |
| `adjustConfidence` | 2 | Records a new confidence for a fact |
| `recordFeedback` | 2 | Records a **feedback** signal against a fact |
| `purgeContent` | 2 | Removes the content of a source and of the facts that depend only on it |
| `recordVerification` | 3 | Records the outcome of verifying a fact |
| `listStaleFacts` | 3 | Lists facts due for verification |
| `listOrphanedFacts` | 3 | Lists facts whose source is gone |
| `listUnfinishedEntities` | 6 | Lists what the domain's due list calls unfinished |
| `mergeEntities`, `undoEntityMerge` | 3 | Records, or withdraws, that two entities are the same |

### Phase 1

```ts
/** Records what was learned from one source, in one commit. */
export declare function recordFacts(
  deps: OperationDeps,
  input: ChangeContext & {
    readonly source: NewSource;
    readonly drafts: readonly FactDraft[];
    /** Live facts this source states again. The source is attached to each; no new row is written. */
    readonly restatedFactIds: readonly FactId[];
  },
): Promise<Result<{ readonly sourceId: SourceId; readonly factIds: readonly FactId[] }>>;

/** Withdraws a fact. With a replacement it is a correction, without one a retraction. */
export declare function invalidateFact(
  deps: OperationDeps,
  input: ChangeContext & {
    readonly factId: FactId;
    /** Why we believe it was wrong. */
    readonly source: NewSource;
    readonly replacement: FactDraft | null;
  },
): Promise<Result<{ readonly invalidatedFactId: FactId; readonly replacementFactId: FactId | null }>>;

/** Says a fact stopped being true at a moment. With a successor it is a succession. */
export declare function endFact(
  deps: OperationDeps,
  input: ChangeContext & {
    readonly factId: FactId;
    readonly validTo: Timestamp;
    /** Why we believe it ended. Attached to the successor, and to the ended copy unless it would let a new caller read it (ADR 0048). */
    readonly source: NewSource;
    readonly successor: FactDraft | null;
  },
): Promise<Result<{ readonly endedFactId: FactId; readonly successorFactId: FactId | null }>>;

/** Live facts with the same subject and predicate whose valid period overlaps the given one. */
export declare function findConflictCandidates(
  deps: Pick<OperationDeps, 'store' | 'now'>,
  input: {
    readonly namespace: Namespace;
    readonly subjectEntityId: EntityId;
    readonly predicate: string;
    readonly validFrom: Timestamp | null;
    readonly validTo: Timestamp | null;
    readonly limit: number;
  },
): Promise<Result<readonly FactWithSources[]>>;
```

How they behave:

- **`recordFacts` is all or nothing.** If any draft breaks the single-value rule, nothing is recorded and the result is `conflict`. Deciding which facts to leave out is the caller's job; the `remember` use case does it before calling.
- **`invalidateFact` with a replacement.** A replacement whose valid period is not given takes the valid period of the fact it corrects. The wrong fact is invalidated and linked to the replacement.
- **`endFact`.** Writes a copy of the fact with `validTo` set, carrying the original's sources plus the new one, and invalidates the original with a link to the copy. `endedFactId` is the identifier of that copy, the fact that is live afterwards. A successor whose `validFrom` is not given starts at `validTo`.
- **A fact has at most one successor link, set when it is invalidated.** A fact retracted with no replacement cannot be linked to one later; the later fact is simply recorded.
- **`findConflictCandidates` does not judge.** It returns the facts worth comparing, by an indexed lookup with a fixed upper bound and no LLM. For a single-valued predicate, any candidate with a different object is a **conflict**. For any predicate, a candidate with the same object is a restatement. Product 2 does the judging in phase 2; in phase 1 the use cases apply only those two deterministic rules.

| Code | `recordFacts` | `invalidateFact` | `endFact` |
|---|---|---|---|
| `invalid_input` | A type or predicate not in the domain; an empty input | The same, for the replacement | The same; `validTo` not after the fact's `validFrom` |
| `not_found` | A restated fact or a referenced entity is missing | The fact is missing | The fact is missing |
| `already_invalidated` | A restated fact is no longer live | The fact is no longer live | The fact is no longer live |
| `already_exists` | A new entity already exists | The same | The same |
| `conflict` | A draft overlaps a live fact | The replacement overlaps a live fact other than the one it replaces | The successor overlaps a live fact other than the one it follows |
| `embedding_failed`, `storage_failed` | Yes | Yes | Yes |

### Phase 2

```ts
/** Changes the valid period of one or more facts in one commit. */
export declare function reviseValidTime(
  deps: OperationDeps,
  input: ChangeContext & {
    readonly source: NewSource;
    readonly revisions: readonly {
      readonly factId: FactId;
      readonly validFrom: Timestamp | null;
      readonly validTo: Timestamp | null;
    }[];
  },
): Promise<Result<{ readonly revisedFactIds: readonly FactId[] }>>;

/** Records a new confidence for a fact. The fact keeps its identifier. */
export declare function adjustConfidence(
  deps: Pick<OperationDeps, 'store' | 'now' | 'newId'>,
  input: ChangeContext & { readonly factId: FactId; readonly confidence: number },
): Promise<Result<{ readonly factId: FactId; readonly previousConfidence: number }>>;

/** Records that someone found a recalled fact right, wrong or out of date. Changes no fact. */
export declare function recordFeedback(
  deps: Pick<OperationDeps, 'store' | 'now' | 'newId'>,
  input: ChangeContext & {
    readonly factId: FactId;
    readonly signal: 'right' | 'wrong' | 'outdated';
    /** What was said, kept as a source so it can be purged. */
    readonly source: NewSource | null;
  },
): Promise<Result<{ readonly feedbackId: string }>>;

/** Removes the content of a source, of every fact that has no other source and of its copies, and of the sources that explained changes to them. */
export declare function purgeContent(
  deps: Pick<OperationDeps, 'store' | 'now' | 'newId'>,
  input: ChangeContext & { readonly sourceId: SourceId },
): Promise<Result<{ readonly purgedSourceIds: readonly SourceId[]; readonly purgedFactIds: readonly FactId[] }>>;
```

- **`reviseValidTime`** exists for the case one fact at a time cannot express: moving the date of a succession means changing the end of one fact and the start of the next together. Each fact is invalidated and superseded by a copy with the new period, and the single-value rule is checked once, on the result. Each copy keeps the original's sources, gains the given one, and copies the original's vector, so the embedder is not called. `revisedFactIds` lists the copies in the order of the input. Errors: as `endFact`, and `invalid_input` for an empty list, a fact listed twice, or a period that does not end after it starts.
- **`adjustConfidence` does not copy the fact.** It commits one `adjust_confidence` change under the operation `confidence_adjustment`, which appends a row to the `fact_confidence` table (fact, confidence, time), and reads return the latest confidence recorded at or before the known-at date; `getFact` and `listFacts` with `live` or `all` return the latest. `previousConfidence` is the confidence a read returned just before the call. A copy per adjustment would change the fact's identifier and its recorded date every time. Confidence changes on feedback or on a failed verification, never on a timer. Errors: `invalid_input`, `not_found`, `already_invalidated`, `storage_failed`.
- **`recordFeedback` decides nothing.** Product 2 reads feedback and then calls `invalidateFact`, `endFact` or `adjustConfidence` under the correction policy of the fact's predicate. For a caller, a fact it may not read is `not_found` and nothing is recorded (FL-147). Errors: `invalid_input`, `not_found`, `storage_failed`.
- **`purgeContent`** is designed in [ADR 0012](adr/0012-purge-is-the-one-exception.md), "The phase 2 design", proven by the [purge spike](../../spikes/purge/README.md), and built in FL-061; the names below are the ones it uses. It covers the target source and every source with the same content hash; every fact whose sources are all among them, and every copy of one, a copy being a fact linked by supersession with the same subject, predicate and object; and the content of every source that explained a change to those facts. Facts that came only from an explaining source are left, as orphaned facts. Purged text becomes `[purged]`, a source's locator and hash become `null`, the new fact of every proposal explained by a purged source has its statement, and its value when the object is a value, replaced by `[purged]` (FL-070, Q-85), as are the names of the entities it would create (FL-154), a live purged fact is also invalidated, and its keyword and vector entries are removed. Names: the change kind `purge_content`, `{ kind: 'purge_content', targetKind: 'source' | 'fact' | 'entity', targetId }`; the operation `purge`; the actions `source.purged` and `fact.purged`; the reason codes `erasure_requested` and `secret_stored`; and `purgedAt: Timestamp | null` on `Fact` and `Source`. Purging what is already purged changes nothing and writes no audit entry. A purged fact keeps its row, read by `getFact` and `listFacts` with the marker; neither lane returns it, and `recall`'s graph lane leaves it out. What the purge leaves in the database's files is cleared afterwards by `@kronomind/storage`: `clearFreedPages` on SQLite, `clearPurgedPostgresRows` on Postgres ([ADR 0047](adr/0047-a-purge-on-postgres-rewrites-the-tables-it-touched.md)). Errors: `not_found`, `storage_failed`.
- **`purgeEntity`** removes an entity's name and everything about it ([ADR 0049](adr/0049-an-entity-can-be-purged-by-name.md), FL-154), in one commit under the operation `purge`. It takes `entityId` and, optionally, `alsoNamed`, other names the texts use for it. It covers the entity and every one merged with it by a merge in force; every fact about them, live or not, with its copies; the sources of those facts, of what explained them, of the feedback on them and of the proposals to change them, and every source with the same content hash; and every other fact from those sources whose statement or value holds one of the names. Any other fact from them is kept, as an orphaned fact. The commit purges facts, then sources, then entities: a store refuses with `conflict` to purge an entity that still has a fact that is not purged, which happens when one was recorded in the meantime, and nothing is changed. A purged entity keeps its row and identifier, its name reads `[purged]`, and its audit entry has the action `entity.purged`. `findEntities` and `listEntities` leave it out, and a fact, a merge or a merge proposal that names it is refused with `not_found`, so the same name recorded later is another entity. It returns the identifiers it purged and, as `mentions`, what still holds one of the names, because the entity cannot be asked about again. **`planEntityPurge`** returns what `purgeEntity` would do, with the facts it would keep and, as `mentions`, everything that stays and holds one of the names, with or without its part in brackets (`findNameMentions`), and changes nothing. Errors of both: `not_found`, also for an entity that is already purged, `storage_failed`; of `purgeEntity` also `conflict`.

Each phase 2 operation adds what it needs: a `Change` kind, an `Operation` name, `AuditAction` values and reason codes. `reviseValidTime` adds only the reason code `period_corrected`: it is made of `record_fact` and `invalidate_fact` changes, and its operation is the existing `revision`. Adding a kind does not change the existing ones.

### Conflict judge

Phase 2. The judge decides; a use case acts on its verdicts with the operations above. The type is in `core`, so that `graph-rag` can receive a judge as a dependency without importing `maintenance`, which implements it as `judgeConflicts` (FL-041).

```ts
/** How many candidates a caller asks findConflictCandidates for when it passes them to a judge. */
export const JUDGE_CANDIDATE_LIMIT = 10;

export type ConflictVerdict =
  | { readonly kind: 'duplicate' }
  | { readonly kind: 'succession'; readonly changedAt: Timestamp }
  | { readonly kind: 'correction' }
  | { readonly kind: 'unrelated' };

export type ConflictJudgeInput = {
  readonly fact: NewFact;
  /** The name of the fact's object entity, for the prompt. Null when the object is a value. */
  readonly objectEntityName: string | null;
  readonly sourceText: string;
  readonly observedAt: Timestamp;
  readonly cardinality: 'single' | 'multi';
  /** As findConflictCandidates returns them. */
  readonly candidates: readonly FactWithSources[];
};

/** One verdict per candidate, in the order of the candidates, or llm_failed. Changes nothing. */
export type ConflictJudge = (input: ConflictJudgeInput) => Promise<Result<readonly ConflictVerdict[]>>;
```

- **Rules before the LLM.** No candidates give no verdicts. A candidate whose object equals the new fact's is a `duplicate`: the same entity, or values equal in the normalised form of `normaliseEntityName`. Under a multi-valued predicate, a candidate with another object is `unrelated`, and so is a candidate whose valid period does not overlap the new fact's. Only the candidates left, of a single-valued predicate, go to the LLM, all in one call with `task: 'conflict_detection'`, each named by an integer index.
- **Code computes the moment of change.** A `succession` carries the new fact's `validFrom` when it is known, and otherwise the time the source was observed. When that is the start of the day the text was written, in the server's time zone, and the stored fact began that same day, `remember` takes the time the text was observed instead, so that something can change twice in one day.
- **No guessing.** A failed call, an answer outside the schema, an index out of range, a repeated index or a candidate left out give `llm_failed`, never a verdict.
- **`JUDGE_CANDIDATE_LIMIT` is 10**, the number of similar memories retrieved in the experiments of the Mem0 paper ([contradiction detection research](../research/technical/contradiction-detection.md), finding 10). It bounds one LLM call. Phase 1's `remember` reads up to 50 candidates for its own two rules; FL-042 decides how the two limits meet when it wires the judge in.

### Feedback responder

Phase 2 (FL-060). `recordFeedback` decides nothing; a responder acts on recorded feedback with the operations above. The type is in `core`, so that `graph-rag` can receive one as a dependency of `giveFeedback` without importing `maintenance`, which implements it as `actOnFeedback`.

```ts
/** What followed from feedback: the change made to the fact, or 'none'. */
export type FeedbackFollowUp = 'confidence_raised' | 'confidence_lowered' | 'retracted' | 'ended' | 'none';

/** Acts on one recorded feedback under the correction policy of the fact's predicate, and says what it did. */
export type FeedbackResponder = (
  deps: OperationDeps,
  input: { readonly namespace: Namespace; readonly factId: FactId; readonly feedbackId: string },
) => Promise<Result<FeedbackFollowUp>>;
```

- **A fixed table, no LLM.** `actOnFeedback` reads the feedback with `listFeedback` and the fact with `getFact`, and then calls one fact operation, in a commit of its own after the one that recorded the feedback:

  | Signal | Policy `automatic` | Policy `human_approval` | Reason code |
  |---|---|---|---|
  | `right` | `adjustConfidence` up by `FEEDBACK_CONFIDENCE_RAISE`, to at most 1: `confidence_raised` | The same | `feedback_right` |
  | `wrong` | `invalidateFact` with no replacement, a retraction: `retracted` | `adjustConfidence` down by `FEEDBACK_CONFIDENCE_DROP`, to at least 0: `confidence_lowered` | `feedback_wrong` |
  | `outdated` | `endFact` with `validTo` at the feedback's `recordedAt` and no successor: `ended`. A fact not yet true cannot end, so its confidence is lowered instead: `confidence_lowered` | `adjustConfidence` down by `FEEDBACK_CONFIDENCE_DROP`: `confidence_lowered` | `feedback_outdated` |

- **The steps are 0.1 up and 0.2 down.** No source gives evidence for a particular value. The drop is the step a contradicted verification takes (FL-051), and the rise is half of it, so that one confirmation does not undo one report.
- **Every follow-up change has the trigger `feedback`**; the feedback itself keeps the trigger of whoever gave it. A retraction or an end is explained by a new source of kind `feedback`, observed at the feedback's `recordedAt`, with no content: what was said is the content of the feedback's own source.
- **Nothing is written, and the result is `none`,** when the fact is no longer live, when the confidence is already at the bound the step moves towards, and, under `automatic`, on `outdated` for a fact whose `validTo` is already at or before the feedback, since ending it then would extend it.
- **It builds no change set and calls no store method that writes.** Errors: `not_found` for feedback that is not on the fact, and the errors of the operation it calls.

### Phase 3

```ts
export type VerificationOutcome = 'confirmed' | 'contradicted' | 'source_missing' | 'inconclusive';

/** Records the outcome of checking a fact against its source. Changes no fact. */
export declare function recordVerification(
  deps: Pick<OperationDeps, 'store' | 'now' | 'newId'>,
  input: ChangeContext & {
    readonly factId: FactId;
    readonly outcome: VerificationOutcome;
    readonly method: 'deterministic' | 'llm';
  },
): Promise<Result<{ readonly verificationId: string }>>;

/** Current facts not verified since a date, least recently verified first. */
export declare function listStaleFacts(
  deps: Pick<OperationDeps, 'store' | 'now'>,
  input: {
    readonly namespace: Namespace;
    /** A fact counts as verified at its latest verification, or at its recording if it has none. */
    readonly notVerifiedSince: Timestamp;
    /** If given, also include current facts with confidence below this, whenever verified. */
    readonly confidenceBelow: number | null;
    readonly limit: number;
  },
): Promise<Result<readonly FactWithSources[]>>;

/** Live facts whose every source has been purged, or whose latest verification found the source missing. */
export declare function listOrphanedFacts(
  deps: Pick<OperationDeps, 'store'>,
  input: { readonly namespace: Namespace; readonly limit: number },
): Promise<Result<readonly FactWithSources[]>>;

export type UnfinishedEntity = {
  readonly entity: Entity;
  /** The last day on which it is on time, or null when no day is known. */
  readonly dueOn: CalendarDay | null;
  /** Whether that day has passed: it is late from the day after. */
  readonly isLate: boolean;
  /** Every fact that is current and touches it. */
  readonly facts: readonly FactWithSources[];
};

/**
 * Phase 6 (FL-159). Every entity of the due list's type that is not in a finished state, soonest
 * first. One with no state is unfinished; one that no current fact is about is left out; archived
 * facts count, and so does what is dated today, from the start of the owner's day. `invalid_input`
 * for a domain with no due list.
 */
export declare function listUnfinishedEntities(
  deps: Pick<OperationDeps, 'store' | 'domain' | 'now'> & { readonly timeZone?: string },
  input: { readonly namespace: Namespace },
): Promise<Result<{ readonly today: CalendarDay; readonly entities: readonly UnfinishedEntity[] }>>;

/** Marks live facts as archived facts, in one commit. Recall leaves them out from FL-073. */
export declare function archiveFacts(
  deps: Pick<OperationDeps, 'store' | 'now' | 'newId'>,
  input: ChangeContext & { readonly factIds: readonly FactId[] },
): Promise<Result<{ readonly archiveIds: readonly string[] }>>;

/** Ends the archiving of a fact. Only this operation unarchives: recall does not. */
export declare function unarchiveFact(
  deps: Pick<OperationDeps, 'store' | 'now' | 'newId'>,
  input: ChangeContext & { readonly factId: FactId },
): Promise<Result<null>>;

/** Records that one entity is the same as another. Facts keep their identifiers. */
export declare function mergeEntities(
  deps: Pick<OperationDeps, 'store' | 'domain' | 'now' | 'newId'>,
  input: ChangeContext & { readonly fromEntityId: EntityId; readonly intoEntityId: EntityId },
): Promise<Result<{ readonly mergeId: string }>>;

/** Withdraws a merge. */
export declare function undoEntityMerge(
  deps: Pick<OperationDeps, 'store' | 'now' | 'newId'>,
  input: ChangeContext & { readonly mergeId: string },
): Promise<Result<{ readonly mergeId: string }>>;

/** Phase 2 (FL-043). Which proposal to decide, and who decides. Only a person may. */
export type DecideProposalInput = { readonly namespace: Namespace; readonly proposalId: string; readonly trigger: Trigger };

/** Phase 2 (FL-043). Stores a succession, a correction or a retraction for a person to approve. Changes no fact. */
export declare function proposeChange(
  deps: OperationDeps,
  input: ChangeContext & {
    readonly storedFactId: FactId;
    readonly supersession: ProposedChange['supersession'];
    readonly newFact: FactDraft | null;
    readonly source: NewSource;
  },
): Promise<Result<{ readonly proposalId: string }>>;

/** Phase 2 (FL-043). Applies a pending proposal and marks it approved, in one commit. */
export declare function approveProposedChange(
  deps: OperationDeps,
  input: DecideProposalInput,
): Promise<Result<{ readonly changedFactId: FactId; readonly newFactId: FactId | null }>>;

/** Phase 2 (FL-043). Marks a pending proposal rejected. Changes no fact. */
export declare function rejectProposedChange(
  deps: Pick<OperationDeps, 'store' | 'now' | 'newId'>,
  input: DecideProposalInput,
): Promise<Result<{ readonly proposalId: string }>>;
```

- **A merge waits for a person under `human_approval` (FL-117, ADR 0037).** `proposeEntityMerge` commits one `record_merge_proposal` under the operation `proposal`. `approveEntityMergeProposal` requires the trigger `person` and commits the `merge_entities` change and the approving `decide_merge_proposal` together, under the operation `merge` and the proposal's reason code, so a refused merge leaves the proposal pending. `rejectEntityMergeProposal` requires the trigger `person` and commits only the decision. `MemoryStore.listEntityMergeProposals` gives every proposal of a namespace, oldest first; the duplicate job proposes no pair that has one.
- **An annotation is recorded in order (FL-115, ADR 0036).** `recordAnnotation(deps, { namespace, trigger, factId, kind, text })` reads the fact with the access of `deps.caller`, answers `not_found` for one it may not read, refuses an empty text and a kind out of order with `invalid_input` (a denial needs an earlier request on the fact, a statement of disagreement an earlier denial, a rebuttal an earlier statement), and commits the source of kind `annotation` that holds the text and one `record_annotation` change under the operation `annotation`, reason code `annotated`. It changes no fact.
- **A proposal holds the operation's input, not its change set (FL-043).** `proposeChange` reads the stored fact, which must be live, refuses a succession that would end it before it began, and commits the source and one `record_proposal` change under the operation `proposal`, with the caller's trigger and reason code. `approveProposedChange` requires the trigger `person`, reads the pending proposal, refuses one whose source was purged with `invalid_input`, and builds the change set of `endFact` or `invalidateFact` from its stored input at that moment (a retraction is `invalidateFact` with no replacement, and a succession with no new fact is `endFact` with no successor, FL-095), with the source recorded with the proposal, which is not recorded again; it adds one `decide_proposal` change and commits both together, under the operation `succession` or `correction` and the proposal's reason code. The facts it writes are therefore recorded at the time of approval, and a known-at question between proposal and approval returns the stored fact unchanged. `rejectProposedChange` requires the trigger `person` and commits one `decide_proposal` change under the operation `proposal`, reason code `requested`. Errors: `invalid_input` for another trigger, `not_found` for a proposal never made in the namespace, `already_exists` for one already decided (told apart by the proposal's audit entries), `already_invalidated` and `conflict` at approval, which leave the proposal pending, `storage_failed`. Who may decide is not checked before the regulated domains ([ADR 0011](adr/0011-namespace-on-every-row.md)).

- **Verification is recorded, not applied.** `recordVerification` (FL-049) commits one `record_verification` change under the operation `verification`, which appends a row to the `fact_verification` table: fact, outcome, method, time. Its audit entry, action `fact.verified`, targets the fact, with `detail` `{ verificationId }`; the outcome and the method are in the row, not in the entry. The reason code for a scheduled check is `verification_due`.
- **A moved anchor is repaired by restatement (FL-054).** When git shows that an anchored file was renamed, the maintenance job attaches a source at the new path with `recordFacts`, with no drafts and the fact in `restatedFactIds`. That commits one `record_source` and one `attach_source` change under the operation `remember`, as any restatement does, with trigger `maintenance` and the reason code `anchor_moved`. No fact row is written and the fact keeps its identifier. The job then records a verification with the same reason code. What follows from a `contradicted` outcome, an invalidation or a lower confidence, is a separate call, so the audit log shows both the finding and the action. Errors: `invalid_input`, `not_found`, `already_invalidated`, `storage_failed`.
- **`listStaleFacts` and `listOrphanedFacts` are reads.** They add two methods to `MemoryStore` in phase 3, backed by the `fact_verification` table. `listStaleFacts` passes its clock's now as `currentAt`. They return an empty list when nothing is due. The latest verification of a fact is the one with the latest time; of two with the same time, the one recorded later. A fact revised into a copy gets a new identifier, and the copy, having no verification, counts as verified at its own recording. `confidenceBelow` outside 0 to 1 is `invalid_input`. Errors: `invalid_input`, `storage_failed`.
- **Archiving is a row, not an edit (FL-065).** `archiveFacts` commits one `archive_fact` change per fact under the operation `archive`, which adds a row to the `fact_archive` table: the fact and since when. `unarchiveFact` commits one `unarchive_fact` change, which sets the row's `unarchived_at` once. Their audit entries, actions `fact.archived` and `fact.unarchived`, target the fact, with `detail` `{ archiveId }`. The caller gives the reason code: `unused` for the archiving job of FL-073, `requested` otherwise. The fact row, its identifier, its `invalidated_at` and its valid time do not change, and an archived fact is still a live fact: it counts for the single-value rule. Every read returns `archivedAt`, the start of the archiving in force, or null. Errors: `invalid_input`, `not_found`, `already_invalidated` for archiving a fact that is not live, `already_exists` for archiving an archived fact or unarchiving one that is not, `storage_failed`.
- **A proposal is a row, decided once (FL-043).** `record_proposal` adds a row to the `proposed_change` table, in state `pending`, and changes no fact; its stored fact must exist in the change set's namespace and its source must be recorded, earlier in the same change set or before. `decide_proposal` sets the state to `approved` or `rejected` and `decidedAt` to the change set's `occurredAt`, once. Their audit entries target the proposal (target kind `proposal`): `proposal.recorded`, with `detail` `{ storedFactId }`, and `proposal.approved` or `proposal.rejected`, with no detail. `listPendingProposals` returns the pending ones, oldest first, each with its stored fact as `getFact` reads it. `listProposalsOfFact` (FL-140) returns every proposal of one stored fact, decided ones too, oldest first; no index serves it, since proposals come only from corrections under `human_approval` and are few. Errors: `not_found` for a stored fact, a source or a proposal not in the namespace, `already_exists` for a used identifier or a proposal already decided, `invalid_input` for a proposal recorded other than pending or decided before its `proposedAt`, `storage_failed`.
- **A value found changed in its source ends the fact (FL-062).** When a domain's structured check reads a different value at `HEAD` than at the fact's anchor, the verification job records `contradicted` first. Then, under policy `automatic`, it calls `endFact`, with the trigger `maintenance` and the reason code `source_changed`: `validTo` is the committer time of the first commit after the anchor in which the value differs, the successor holds the new value, and the source is the file at `HEAD`. Under `human_approval`, or when the value is gone at `HEAD`, nothing changes and the fact is flagged.
- **An LLM verdict only lowers confidence (FL-051).** For a fact whose file changed and that no deterministic rung decided, the verification job may ask an LLM, with the task `verification`, whether the file at `HEAD` still supports the fact. The answer is recorded with method `llm`. On `contradicted` the job calls `adjustConfidence` to lower the confidence by a fixed step, with trigger `maintenance` and the reason code `verification_failed`, and flags the fact. No fact is ended or invalidated on an LLM verdict. No file is sent that is over a size limit or that the secret check matches.
- **Recall leaves archived facts out of a question about now (FL-073).** `recall` passes `excludeArchived` to its three lanes when no as-of or known-at date is given and `includeArchived` is not set; the stores apply it with the time predicate, before the limit. Every other read returns archived facts. Recalling an archived fact does not unarchive it.
- **A merge is a row, not an edit.** `mergeEntities` (FL-052) commits one `merge_entities` change under the operation `merge`, which adds a row to an `entity_merge` table: from, into, when. Its audit entry, action `entity.merged`, targets the entity merged from, with `detail` `{ intoEntityId, mergeId }`; the reason code for a duplicate is `same_entity`. `listEntityMerges` reads the merges of a namespace, undone ones included. No entity and no fact is rewritten. Reads resolve identifiers through the merges that have not been undone, following a chain if the target was itself merged later.
- **A merge can be refused.** If the two entities hold live facts for the same single-valued predicate with different objects and overlapping valid periods, merging them would break the single-value rule. `mergeEntities` then returns `conflict` with those facts and merges nothing. Product 2 resolves them first. Reads resolve through whole chains of merges: with A merged into B and B into C, the facts of all three are read under C. A merge that would make a cycle is `invalid_input` (FL-063). Two entities of different types can be merged, because the same thing is sometimes extracted under two types. Other errors: `not_found`; `invalid_input` for an entity merged with itself; `already_exists` when the first entity is already merged; `storage_failed`.
- **The single-value rule after a merge (FL-063).** A merge is refused when the two entities, each with everything already merged into it, hold live facts for the same single-valued predicate with different objects and overlapping valid periods. Two such facts with the same object are not refused: the merge leaves both live, each a restatement of the other, under the merged entity. Objects are compared as stored, as the restatement rule compares them: the same entity identifier, or the same value. The store's rule inside `commit` keeps checking only the facts a change set records, against every live fact of the merged subjects, so the two restating facts stay as they are and a later value that differs from them is refused as before. Which predicates are single-valued reaches the store in the `merge_entities` change, from the domain `mergeEntities` is given, and the check is made inside the commit.
- **Undoing a merge** (`undoEntityMerge`, FL-063) commits one `undo_entity_merge` change, which sets `undone_at` on its row, once; its audit entry, action `entity.merge_undone`, targets the entity merged from, with `detail` `{ mergeId }`. In a chain only that merge is withdrawn. Facts recorded against either entity before or after the merge stay with the entity they were recorded against, so nothing needs to be moved back. Errors: `not_found`, `already_exists` if already undone, `storage_failed`.

## Use cases

The use cases in `@kronomind/graph-rag`, one per file. Phase 1. An MCP tool handler calls exactly one.

```ts
export type RememberDeps = OperationDeps & {
  readonly llm: LlmClient;
  /** Phase 2 (FL-042). Without it, a conflict is skipped as in phase 1. */
  readonly judge?: ConflictJudge;
  /** FL-078. The repository the memory is about; the extraction reads "we" and "this repository" as it. */
  readonly repositoryName?: string;
  /** FL-157. The time zone the writer's days are counted in; the extraction input then names the writer's day. */
  readonly timeZone?: string;
};

/** Where new information came from, as a caller gives it. */
export type SourceInput = { readonly kind: string; readonly locator: string | null; readonly version: string | null };

/** A fact given by name, before its entities are resolved. */
export type StructuredFactInput = {
  readonly subject: { readonly type: string; readonly name: string };
  readonly predicate: string;
  readonly object:
    | { readonly kind: 'entity'; readonly type: string; readonly name: string }
    | { readonly kind: 'value'; readonly value: string };
  readonly statement: string;
  readonly confidence: number;
  readonly validFrom: Timestamp | null;
  readonly validTo: Timestamp | null;
};

export type RememberedFact = FactWithSources & {
  /** 'restated' when the fact was already live and only gained a source. */
  readonly outcome: 'recorded' | 'restated';
  /** Phase 2 (FL-042). The stored fact this one took the place of, and how, or null. */
  readonly supersedes: { readonly factId: FactId; readonly kind: 'succession' | 'correction' } | null;
};

/** An extracted fact that was not recorded. */
export type SkippedFact = {
  readonly statement: string;
  /** `value_not_accepted` (FL-156): the object breaks the predicate's value rule. */
  readonly reason:
    | 'conflicts_with_stored_fact'
    | 'conflicts_within_text'
    | 'proposal_stored'
    | 'value_not_accepted';
  readonly conflictingFactIds: readonly FactId[];
  /** Phase 2 (FL-070). The proposal stored in its place, for `proposal_stored`; otherwise null. */
  readonly proposalId: string | null;
};

/** Extracts entities and facts from text, resolves the entities, and records the facts. */
export declare function remember(
  deps: RememberDeps,
  input: {
    readonly namespace: Namespace;
    readonly text: string;
    readonly source: SourceInput;
    readonly trigger: Trigger;
  },
): Promise<Result<{ readonly facts: readonly RememberedFact[]; readonly skipped: readonly SkippedFact[] }>>;

/** Records facts that are already structured. Makes no LLM call. */
export declare function recordStructuredFacts(
  deps: OperationDeps,
  input: {
    readonly namespace: Namespace;
    readonly facts: readonly StructuredFactInput[];
    readonly source: SourceInput;
    readonly trigger: Trigger;
  },
): Promise<Result<{ readonly facts: readonly RememberedFact[] }>>;

/** Applies a report that a fact was wrong or is no longer true, with an optional fact to take its place. */
export declare function changeFact(
  deps: OperationDeps,
  input: {
    readonly namespace: Namespace;
    readonly factId: FactId;
    readonly because: 'was_wrong' | 'no_longer_true';
    /** With 'no_longer_true': when it stopped. Null means now. */
    readonly endedAt: Timestamp | null;
    /** The reporter's explanation. Stored as the content of a source. */
    readonly explanation: string;
    readonly replacement: StructuredFactInput | null;
    readonly trigger: Trigger;
  },
): Promise<Result<{ readonly invalidatedFactId: FactId; readonly replacement: FactWithSources | null }>>;

export type GiveFeedbackDeps = OperationDeps & {
  /** Phase 2 (FL-060). Acts on the feedback once it is recorded. Without it, nothing follows. */
  readonly feedbackResponder?: FeedbackResponder;
};

/** Phase 2. Records that a recalled fact was found right, wrong or out of date, and acts on it. */
export declare function giveFeedback(
  deps: GiveFeedbackDeps,
  input: {
    readonly namespace: Namespace;
    readonly factId: FactId;
    readonly signal: 'right' | 'wrong' | 'outdated';
    /** Stored as the content of a source of kind 'agent_note'. Null or blank for none. */
    readonly comment: string | null;
    readonly trigger: Trigger;
  },
): Promise<Result<{ readonly feedbackId: string; readonly followUp: FeedbackFollowUp }>>;

/** Answers a question with the matching facts, filtered by time. */
export declare function recall(
  deps: Pick<OperationDeps, 'store' | 'embedder' | 'now'>,
  input: {
    readonly namespace: Namespace;
    readonly question: string;
    readonly validAt: Timestamp | null;
    readonly knownAt: Timestamp | null;
    readonly limit: number;
  },
): Promise<Result<{ readonly facts: readonly RecalledFact[] }>>;

/** Returns the facts linked to this one by supersession, with the audit entries for each. */
export declare function getFactHistory(
  deps: Pick<OperationDeps, 'store' | 'domain'>,
  input: { readonly namespace: Namespace; readonly factId: FactId },
): Promise<Result<{ readonly entries: readonly FactHistoryEntry[] }>>;

/**
 * Phase 6 (FL-159, ADR 0051). What is unfinished and due up to a day, today when none is given, and
 * apart from it what has no day. Only for a server with no caller. Makes no LLM call.
 */
export declare function listDue(
  deps: Pick<OperationDeps, 'store' | 'domain' | 'now'> & { readonly timeZone?: string; readonly caller: null },
  input: { readonly namespace: Namespace; readonly until: CalendarDay | null },
): Promise<
  Result<{
    readonly today: CalendarDay;
    readonly until: CalendarDay;
    readonly due: readonly (UnfinishedEntity & { readonly dueOn: CalendarDay })[];
    readonly undated: readonly UnfinishedEntity[];
  }>
>;

export type RecalledFact = FactWithSources & {
  /** Rank-fusion result. How well the fact matches the question, not how true it is. */
  readonly score: number;
};

/** An audit entry with the content of the source that explains it, or null if there is none or it was purged. */
export type ExplainedAuditEntry = AuditEntry & { readonly explanation: string | null };

export type FactHistoryEntry = FactWithSources & { readonly auditEntries: readonly ExplainedAuditEntry[] };
```

- **`remember`** asks the LLM for facts using the domain's entity types and predicates, which the extraction schema lists as closed sets. It resolves each entity by name, preferring an existing entity of any type when exactly one has that name, unless the domain keeps its entity types apart. It then sorts the extracted facts with `findConflictCandidates`: a fact that restates a live one gains the source; a fact that conflicts with a stored fact, or with another fact from the same text, is returned in `skipped`; the rest are recorded. One call to `recordFacts` writes everything but the corrections. From phase 2 (FL-042), with a conflict judge in its dependencies and the correction policy `automatic`, a fact that conflicts with a stored fact goes to the judge: on `succession` the stored fact is ended by `endFact` with the new fact as successor, on `correction` it is invalidated by `invalidateFact` with the new fact as replacement, each in its own commit after the first, with its own source holding the same text and the reason code `judged_ended` or `judged_wrong` ([ADR 0022](adr/0022-remember-commits-each-correction-on-its-own.md)). Purge covers every one of those sources, since they share a content hash. Under the policy `human_approval` (FL-070) the same judgement stores a proposal with `proposeChange` instead, with the text as its source and the reason code `judged_ended` or `judged_wrong`; the stored fact is not changed, and the new fact is returned in `skipped` with the reason `proposal_stored` and the proposal's identifier. A fact judged `unrelated` that still overlaps, a judge that fails, a succession whose moment of change is not after the stored fact's start, unless the change is dated the day of the text and the text is later than that start, when the moment of the text is the moment of change, and a fact that more than one stored fact would give way to are skipped as in phase 1. A fact whose text gives no date has `validFrom: null`, meaning the start is unknown, so it is returned for any earlier as-of date.
- **`recordStructuredFacts`** applies the same restatement rule, and returns `conflict` instead of skipping.
- **Secrets are refused.** `remember`, `recordStructuredFacts`, `changeFact` and `giveFeedback` check their text against a fixed list of secret patterns before anything is stored or sent to the LLM, and return `invalid_input` naming the kind of secret, never the secret.
- **`giveFeedback`** checks the comment against the secret patterns and refuses it with `invalid_input` before anything is stored. Otherwise it calls `recordFeedback` once, with reason code `feedback_given` and the comment, if any, as the content of a source observed now. With a feedback responder among its dependencies (FL-060), it then calls the responder with its own dependencies and the new feedback's identifier, and `followUp` is what the responder did; the composition root passes `actOnFeedback` from `@kronomind/maintenance`. That is a second commit: if it fails, the result is its error and the feedback stays on record. Without a responder, no fact changes and `followUp` is `none`.
- **`changeFact`** resolves the replacement's entities, then calls `invalidateFact` for `was_wrong` or `endFact` for `no_longer_true`. It is one commit either way.
- **`recall`** runs the vector and keyword lanes, then the graph lane: the live facts that touch the entities the first two found, ranked by how many of those entities each fact touches and then by how recently it was recorded. The three ranked lists are merged by weighted reciprocal rank fusion, a pure function tested without a database. If only `knownAt` is given, `validAt` takes the same date, so the question means "what did Kronomind believe was true then".
- **`getFactHistory`** follows supersession links in both directions from the given fact, and reads each audit entry's explaining source with `getSource` to fill `explanation`. For a single-valued predicate it also includes every other fact for the same subject and predicate, which is the timeline of that value. Entries are ordered by valid time, then by recorded time.
