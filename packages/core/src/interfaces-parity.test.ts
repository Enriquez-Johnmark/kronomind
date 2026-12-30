// Checks, in the type check, that each type derived from a schema has the shape that
// docs/architecture/INTERFACES.md commits to. The declarations under "Reference" are copied
// from that document. If a schema drifts from it, this file stops compiling.
import type { z } from 'zod';
import { describe, expect, it } from 'vitest';
import type { AuditAction, AuditEntry, Operation, ReasonCode, Trigger } from './audit.ts';
import type { Change, ChangeSet, CommitReceipt } from './change-set.ts';
import type { Domain, PredicateDefinition } from './domain.ts';
import type { Embedder } from './embedder.ts';
import type { EntityMerge } from './entity-merge.ts';
import type { EntityMergeProposal } from './entity-merge-proposal.ts';
import type { FactUsage } from './fact-usage.ts';
import type { FactVerification } from './fact-verification.ts';
import type { Feedback } from './feedback.ts';
import type { ProposedChange } from './proposed-change.ts';
import type {
  Annotation,
  Entity,
  EntityId,
  Fact,
  FactId,
  FactObject,
  FactWithSources,
  Namespace,
  Source,
  SourceId,
  TimeFilter,
} from './fact.ts';
import type { LlmClient } from './llm-client.ts';
import type { MemoryStore } from './memory-store.ts';
import type { OperationDeps } from './operation-deps.ts';
import type { ErrorCode, Result } from './result.ts';
import type { ReadRecord } from './read-record.ts';
import type { Timestamp } from './timestamp.ts';
import type { Caller, CallerToken } from './caller.ts';

/** True when each type is assignable to the other. */
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;

// --- Reference: copied from INTERFACES.md ---

type RefNamespace = string;
type RefEntityId = string;
type RefFactId = string;
type RefSourceId = string;

type RefEntity = {
  readonly id: RefEntityId;
  readonly namespace: RefNamespace;
  readonly type: string;
  readonly name: string;
  readonly createdAt: Timestamp;
};

type RefFactObject =
  | { readonly kind: 'entity'; readonly entityId: RefEntityId }
  | { readonly kind: 'value'; readonly value: string; readonly unit?: string };

type RefFact = {
  readonly id: RefFactId;
  readonly namespace: RefNamespace;
  readonly subjectEntityId: RefEntityId;
  readonly predicate: string;
  readonly object: RefFactObject;
  readonly statement: string;
  readonly confidence: number;
  readonly validFrom: Timestamp | null;
  readonly validTo: Timestamp | null;
  readonly createdAt: Timestamp;
  readonly invalidatedAt: Timestamp | null;
  readonly supersededByFactId: RefFactId | null;
  /** Phase 2. When the text was purged and replaced by the marker '[purged]' (ADR 0012), or null. */
  readonly purgedAt: Timestamp | null;
};

type RefSource = {
  readonly id: RefSourceId;
  readonly namespace: RefNamespace;
  readonly kind: string;
  readonly locator: string | null;
  readonly version: string | null;
  readonly content: string | null;
  readonly contentHash: string | null;
  readonly observedAt: Timestamp;
  readonly createdAt: Timestamp;
  /** Phase 2. When the content and locator were purged (ADR 0012), or null. */
  readonly purgedAt: Timestamp | null;
  /** Phase 4 (FL-108, ADR 0031). Who may read the source, or null when every caller may. */
  readonly accessLabel: string | null;
};

type RefTrigger = 'agent' | 'person' | 'feedback' | 'maintenance';
type RefOperation =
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
  | 'proposal'
  | 'annotation';
type RefReasonCode =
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
  | 'feedback_outdated'
  | 'annotated';
type RefAuditAction =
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
  | 'proposal.rejected'
  | 'fact.annotated';

type RefAuditEntry = {
  readonly id: number;
  readonly namespace: RefNamespace;
  readonly operationId: string;
  readonly operation: RefOperation;
  readonly action: RefAuditAction;
  readonly targetKind: 'entity' | 'source' | 'fact' | 'feedback' | 'proposal';
  readonly targetId: string;
  readonly trigger: RefTrigger;
  readonly callerId: string | null;
  readonly reasonCode: RefReasonCode;
  readonly sourceId: RefSourceId | null;
  readonly detail: Readonly<Record<string, string | number | null>> | null;
  readonly occurredAt: Timestamp;
};

type RefTimeFilter = { readonly validAt: Timestamp; readonly knownAt: Timestamp };

/** FL-117, ADR 0037. A merge of two entities held for a person. */
type RefEntityMergeProposal = {
  readonly id: string;
  readonly namespace: RefNamespace;
  readonly fromEntityId: RefEntityId;
  readonly intoEntityId: RefEntityId;
  readonly reasonCode: RefReasonCode;
  readonly proposedAt: Timestamp;
  readonly state: 'pending' | 'approved' | 'rejected';
  readonly decidedAt: Timestamp | null;
};

/** FL-115, ADR 0036. A note linked to one fact, with its text in its own source. */
type RefAnnotation = {
  readonly id: string;
  readonly namespace: RefNamespace;
  readonly factId: RefFactId;
  readonly kind: 'amendment_request' | 'amendment_denial' | 'statement_of_disagreement' | 'rebuttal';
  readonly sourceId: RefSourceId;
  readonly createdAt: Timestamp;
};

type RefFactWithSources = {
  readonly fact: RefFact;
  readonly subject: RefEntity;
  readonly objectEntity: RefEntity | null;
  readonly sources: readonly RefSource[];
  readonly annotations: readonly { readonly annotation: RefAnnotation; readonly source: RefSource }[];
  readonly archivedAt: Timestamp | null;
};

type RefChange =
  | { readonly kind: 'create_entity'; readonly entity: RefEntity }
  | { readonly kind: 'record_source'; readonly source: RefSource }
  | {
      readonly kind: 'record_fact';
      readonly fact: RefFact;
      readonly sourceIds: readonly [RefSourceId, ...RefSourceId[]];
      readonly embedding: Float32Array | { readonly copyFromFactId: RefFactId };
      readonly singleValued: boolean;
    }
  | { readonly kind: 'attach_source'; readonly factId: RefFactId; readonly sourceId: RefSourceId }
  | {
      readonly kind: 'invalidate_fact';
      readonly factId: RefFactId;
      readonly supersededByFactId: RefFactId | null;
    }
  | { readonly kind: 'adjust_confidence'; readonly factId: RefFactId; readonly confidence: number }
  | { readonly kind: 'record_feedback'; readonly feedback: RefFeedback }
  | {
      readonly kind: 'purge_content';
      readonly targetKind: 'source' | 'fact' | 'entity';
      readonly targetId: string;
    }
  | {
      readonly kind: 'merge_entities';
      readonly merge: RefEntityMerge;
      readonly singleValuedPredicates: readonly string[];
    }
  | { readonly kind: 'undo_entity_merge'; readonly mergeId: string; readonly fromEntityId: RefEntityId }
  | { readonly kind: 'record_verification'; readonly verification: RefFactVerification }
  | { readonly kind: 'archive_fact'; readonly archiveId: string; readonly factId: RefFactId }
  | { readonly kind: 'unarchive_fact'; readonly factId: RefFactId }
  | { readonly kind: 'record_proposal'; readonly proposal: RefProposedChange }
  | { readonly kind: 'record_annotation'; readonly annotation: RefAnnotation }
  | { readonly kind: 'record_merge_proposal'; readonly proposal: RefEntityMergeProposal }
  | {
      readonly kind: 'decide_merge_proposal';
      readonly proposalId: string;
      readonly decision: 'approved' | 'rejected';
    }
  | {
      readonly kind: 'decide_proposal';
      readonly proposalId: string;
      readonly decision: 'approved' | 'rejected';
    };

type RefProposedChange = {
  readonly id: string;
  readonly namespace: RefNamespace;
  readonly storedFactId: RefFactId;
  readonly supersession:
    | { readonly kind: 'succession'; readonly changedAt: Timestamp }
    | { readonly kind: 'correction' }
    | { readonly kind: 'retraction' };
  readonly newFact: {
    readonly fact: {
      readonly subjectEntityId: RefEntityId;
      readonly predicate: string;
      readonly object: RefFactObject;
      readonly statement: string;
      readonly confidence: number;
      readonly validFrom: Timestamp | null;
      readonly validTo: Timestamp | null;
    };
    readonly newEntities: readonly {
      readonly id: RefEntityId;
      readonly type: string;
      readonly name: string;
    }[];
  } | null;
  readonly sourceId: RefSourceId;
  readonly reasonCode: RefReasonCode;
  readonly proposedAt: Timestamp;
  readonly state: 'pending' | 'approved' | 'rejected';
  readonly decidedAt: Timestamp | null;
};

type RefFactVerification = {
  readonly id: string;
  readonly namespace: RefNamespace;
  readonly factId: RefFactId;
  readonly outcome: 'confirmed' | 'contradicted' | 'source_missing' | 'inconclusive';
  readonly method: 'deterministic' | 'llm';
  readonly verifiedAt: Timestamp;
};

type RefFactUsage = {
  readonly factId: RefFactId;
  readonly lastRecalledAt: Timestamp;
  readonly recallCount: number;
};

type RefEntityMerge = {
  readonly id: string;
  readonly namespace: RefNamespace;
  readonly fromEntityId: RefEntityId;
  readonly intoEntityId: RefEntityId;
  readonly mergedAt: Timestamp;
  readonly undoneAt: Timestamp | null;
};

type RefFeedback = {
  readonly id: string;
  readonly namespace: RefNamespace;
  readonly factId: RefFactId;
  readonly signal: 'right' | 'wrong' | 'outdated';
  readonly trigger: RefTrigger;
  readonly sourceId: RefSourceId | null;
  readonly recordedAt: Timestamp;
};

type RefChangeSet = {
  readonly namespace: RefNamespace;
  readonly operationId: string;
  readonly operation: RefOperation;
  readonly trigger: RefTrigger;
  readonly callerId: string | null;
  readonly reasonCode: RefReasonCode;
  readonly explainedBySourceId: RefSourceId | null;
  readonly occurredAt: Timestamp;
  readonly changes: readonly RefChange[];
};

type RefCommitReceipt = { readonly operationId: string; readonly auditEntryCount: number };

type RefPredicateDefinition = {
  readonly name: string;
  readonly description: string;
  readonly cardinality: 'single' | 'multi';
  readonly correctionPolicy?: 'automatic' | 'human_approval';
  readonly valueRule?:
    | { readonly kind: 'calendar_date' }
    | { readonly kind: 'one_of'; readonly values: readonly string[] };
};

type RefDomain = {
  readonly name: string;
  readonly entityTypes: readonly string[];
  readonly predicates: readonly RefPredicateDefinition[];
  readonly extractionInstructions: string;
  readonly correctionPolicy: 'automatic' | 'human_approval';
  readonly keepsEntityTypesApart?: boolean;
  readonly dueList?: {
    readonly entityType: string;
    readonly datePredicate: string;
    readonly statePredicate: string;
    readonly finishedStates: readonly string[];
  };
};

type RefLlmTask = 'extraction' | 'conflict_detection' | 'verification' | 'entity_matching';

interface RefLlmClient {
  generateObject<T>(request: {
    readonly task: RefLlmTask;
    readonly instructions: string;
    readonly input: string;
    readonly schema: z.ZodType<T>;
  }): Promise<Result<T>>;
}

interface RefEmbedder {
  readonly model: string;
  readonly dimensions: number;
  embed(
    texts: readonly string[],
    purpose: 'statement' | 'question',
  ): Promise<Result<readonly Float32Array[]>>;
}

type RefCaller = {
  readonly id: string;
  readonly namespace: RefNamespace;
  readonly name: string;
  readonly accessLabels: readonly string[];
  readonly canApprove: boolean;
  readonly createdAt: Timestamp;
  readonly revokedAt: Timestamp | null;
};

type RefCallerToken = {
  readonly id: string;
  readonly callerId: string;
  readonly namespace: RefNamespace;
  readonly digest: string;
  readonly createdAt: Timestamp;
  readonly revokedAt: Timestamp | null;
};

/** Phase 4 (FL-109, ADR 0032). One read by a caller, or one refused request. */
type RefReadRecord = {
  readonly id: string;
  readonly namespace: RefNamespace;
  readonly callerId: string | null;
  readonly readAt: Timestamp;
  readonly kind: 'recall' | 'fact_history' | 'list_proposals' | 'record_fact' | 'refused';
  readonly outcome: 'ok' | 'unauthorized' | ErrorCode;
  readonly factIds: readonly RefFactId[];
};

/** Phase 4 (FL-108, ADR 0031). A caller's access labels, or null for a read with no caller. */
type RefReadAccess = readonly string[] | null;

interface RefMemoryStore {
  commit(changeSet: RefChangeSet): Promise<Result<RefCommitReceipt>>;
  findEntities(query: {
    readonly namespace: RefNamespace;
    readonly name: string;
    readonly type: string | null;
  }): Promise<Result<readonly RefEntity[]>>;
  getFact(query: {
    readonly namespace: RefNamespace;
    readonly factId: RefFactId;
    readonly access: RefReadAccess;
  }): Promise<Result<RefFactWithSources | null>>;
  listFacts(query: {
    readonly namespace: RefNamespace;
    readonly subjectEntityId: RefEntityId | null;
    readonly predicate: string | null;
    readonly touchingEntityIds: readonly RefEntityId[] | null;
    readonly supersededByFactId: RefFactId | null;
    readonly time: RefTimeFilter | 'live' | 'all';
    readonly limit: number;
    readonly excludeArchived?: boolean;
    readonly access: RefReadAccess;
  }): Promise<Result<readonly RefFactWithSources[]>>;
  searchFactsByVector(query: {
    readonly namespace: RefNamespace;
    readonly vector: Float32Array;
    readonly time: RefTimeFilter;
    readonly limit: number;
    readonly excludeArchived?: boolean;
    readonly access: RefReadAccess;
  }): Promise<Result<readonly RefFactWithSources[]>>;
  searchFactsByKeyword(query: {
    readonly namespace: RefNamespace;
    readonly text: string;
    readonly time: RefTimeFilter;
    readonly limit: number;
    readonly excludeArchived?: boolean;
    readonly access: RefReadAccess;
  }): Promise<Result<readonly RefFactWithSources[]>>;
  getSource(query: {
    readonly namespace: RefNamespace;
    readonly sourceId: RefSourceId;
  }): Promise<Result<RefSource | null>>;
  listAuditEntries(query: {
    readonly namespace: RefNamespace;
    readonly targetKind: RefAuditEntry['targetKind'];
    readonly targetId: string;
  }): Promise<Result<readonly RefAuditEntry[]>>;
  listFactsOfSources(query: {
    readonly namespace: RefNamespace;
    readonly sourceIds: readonly RefSourceId[];
  }): Promise<Result<readonly RefFactWithSources[]>>;
  findSourcesByContentHash(query: {
    readonly namespace: RefNamespace;
    readonly contentHash: string;
  }): Promise<Result<readonly RefSource[]>>;
  findNameMentions(query: { readonly namespace: RefNamespace; readonly names: readonly string[] }): Promise<
    Result<{
      readonly entities: readonly RefEntity[];
      readonly facts: readonly RefFactWithSources[];
      readonly sources: readonly RefSource[];
      readonly proposals: readonly RefProposedChange[];
    }>
  >;
  recordFactUsage(usage: {
    readonly namespace: RefNamespace;
    readonly factIds: readonly RefFactId[];
    readonly recalledAt: Timestamp;
  }): Promise<Result<null>>;
  createCaller(input: { readonly caller: RefCaller; readonly token: RefCallerToken }): Promise<Result<null>>;
  /**
   * EPIC-15. Adds a token to a live caller. `not_found` for no such caller in the namespace,
   * `already_invalidated` for a revoked one, `already_exists` for a taken identifier or digest.
   */
  addCallerToken(token: RefCallerToken): Promise<Result<null>>;

  /** EPIC-15. Revokes a caller and so all its tokens, once. `not_found`, or `already_invalidated` when already revoked. */
  revokeCaller(input: {
    readonly namespace: RefNamespace;
    readonly callerId: string;
    readonly revokedAt: Timestamp;
  }): Promise<Result<null>>;

  /** EPIC-15. Revokes one token, once. `not_found`, or `already_invalidated` when already revoked. */
  revokeCallerToken(input: {
    readonly namespace: RefNamespace;
    readonly tokenId: string;
    readonly revokedAt: Timestamp;
  }): Promise<Result<null>>;

  /** EPIC-15. Every caller of a namespace with its tokens, oldest first; a token by identifier and dates, never its digest. */
  listCallers(query: { readonly namespace: RefNamespace }): Promise<
    Result<
      readonly {
        readonly caller: RefCaller;
        readonly tokens: readonly {
          readonly id: string;
          readonly createdAt: Timestamp;
          readonly revokedAt: Timestamp | null;
        }[];
      }[]
    >
  >;

  findCallerByTokenDigest(query: {
    readonly namespace: RefNamespace;
    readonly digest: string;
  }): Promise<Result<RefCaller | null>>;
  recordRead(record: RefReadRecord): Promise<Result<null>>;
  listEntityMergeProposals(query: {
    readonly namespace: RefNamespace;
  }): Promise<Result<readonly RefEntityMergeProposal[]>>;
  listReadRecords(query: {
    readonly namespace: RefNamespace;
    readonly callerId: string | null;
    readonly factId: RefFactId | null;
    readonly readFrom: Timestamp | null;
    readonly readUntil: Timestamp | null;
    readonly limit: number;
  }): Promise<Result<readonly RefReadRecord[]>>;
  getFactUsage(query: {
    readonly namespace: RefNamespace;
    readonly factId: RefFactId;
  }): Promise<Result<RefFactUsage | null>>;
  getUsageTrackingStart(query: { readonly namespace: RefNamespace }): Promise<Result<Timestamp | null>>;
  listEntityMerges(query: { readonly namespace: RefNamespace }): Promise<Result<readonly RefEntityMerge[]>>;
  listFeedback(query: {
    readonly namespace: RefNamespace;
    readonly factId: RefFactId;
  }): Promise<Result<readonly RefFeedback[]>>;
  listEntities(query: {
    readonly namespace: RefNamespace;
    readonly afterEntityId: RefEntityId | null;
    readonly limit: number;
  }): Promise<Result<readonly RefEntity[]>>;
  listUnusedFacts(query: {
    readonly namespace: RefNamespace;
    readonly currentAt: Timestamp;
    readonly unusedSince: Timestamp;
    readonly limit: number;
  }): Promise<Result<readonly RefFactWithSources[]>>;
  listVerifications(query: {
    readonly namespace: RefNamespace;
    readonly factId: RefFactId;
  }): Promise<Result<readonly RefFactVerification[]>>;
  listStaleFacts(query: {
    readonly namespace: RefNamespace;
    readonly currentAt: Timestamp;
    readonly notVerifiedSince: Timestamp;
    readonly confidenceBelow: number | null;
    readonly limit: number;
  }): Promise<Result<readonly RefFactWithSources[]>>;
  listOrphanedFacts(query: {
    readonly namespace: RefNamespace;
    readonly limit: number;
  }): Promise<Result<readonly RefFactWithSources[]>>;
  listPendingProposals(query: {
    readonly namespace: RefNamespace;
    readonly access: RefReadAccess;
  }): Promise<
    Result<readonly { readonly proposal: RefProposedChange; readonly storedFact: RefFactWithSources }[]>
  >;
  listProposalsOfFact(query: {
    readonly namespace: RefNamespace;
    readonly factId: RefFactId;
  }): Promise<Result<readonly RefProposedChange[]>>;
  close(): Promise<void>;
}

type RefOperationDeps = {
  readonly store: RefMemoryStore;
  readonly embedder: RefEmbedder;
  readonly domain: RefDomain;
  readonly now: () => Timestamp;
  readonly newId: () => string;
  readonly caller: RefCaller | null;
};

// --- The check: every line must be `true`, or this file does not compile ---

const parity: {
  readonly Namespace: Same<Namespace, RefNamespace>;
  readonly EntityId: Same<EntityId, RefEntityId>;
  readonly FactId: Same<FactId, RefFactId>;
  readonly SourceId: Same<SourceId, RefSourceId>;
  readonly Entity: Same<Entity, RefEntity>;
  readonly FactObject: Same<FactObject, RefFactObject>;
  readonly Fact: Same<Fact, RefFact>;
  readonly Source: Same<Source, RefSource>;
  readonly Trigger: Same<Trigger, RefTrigger>;
  readonly Operation: Same<Operation, RefOperation>;
  readonly ReasonCode: Same<ReasonCode, RefReasonCode>;
  readonly AuditAction: Same<AuditAction, RefAuditAction>;
  readonly AuditEntry: Same<AuditEntry, RefAuditEntry>;
  readonly TimeFilter: Same<TimeFilter, RefTimeFilter>;
  readonly PredicateDefinition: Same<PredicateDefinition, RefPredicateDefinition>;
  readonly Domain: Same<Domain, RefDomain>;
  readonly Feedback: Same<Feedback, RefFeedback>;
  readonly EntityMerge: Same<EntityMerge, RefEntityMerge>;
  readonly FactUsage: Same<FactUsage, RefFactUsage>;
  readonly FactVerification: Same<FactVerification, RefFactVerification>;
  readonly ProposedChange: Same<ProposedChange, RefProposedChange>;
  readonly Caller: Same<Caller, RefCaller>;
  readonly CallerToken: Same<CallerToken, RefCallerToken>;
  readonly ReadRecord: Same<ReadRecord, RefReadRecord>;
  readonly Annotation: Same<Annotation, RefAnnotation>;
  readonly EntityMergeProposal: Same<EntityMergeProposal, RefEntityMergeProposal>;
  readonly Change: Same<Change, RefChange>;
  readonly ChangeSet: Same<ChangeSet, RefChangeSet>;
  readonly CommitReceipt: Same<CommitReceipt, RefCommitReceipt>;
  readonly FactWithSources: Same<FactWithSources, RefFactWithSources>;
  readonly LlmClient: Same<LlmClient, RefLlmClient>;
  readonly Embedder: Same<Embedder, RefEmbedder>;
  readonly MemoryStore: Same<MemoryStore, RefMemoryStore>;
  readonly OperationDeps: Same<OperationDeps, RefOperationDeps>;
} = {
  Namespace: true,
  EntityId: true,
  FactId: true,
  SourceId: true,
  Entity: true,
  FactObject: true,
  Fact: true,
  Source: true,
  Trigger: true,
  Operation: true,
  ReasonCode: true,
  AuditAction: true,
  AuditEntry: true,
  TimeFilter: true,
  PredicateDefinition: true,
  Domain: true,
  Feedback: true,
  EntityMerge: true,
  FactUsage: true,
  FactVerification: true,
  ProposedChange: true,
  Caller: true,
  CallerToken: true,
  ReadRecord: true,
  Annotation: true,
  EntityMergeProposal: true,
  Change: true,
  ChangeSet: true,
  CommitReceipt: true,
  FactWithSources: true,
  LlmClient: true,
  Embedder: true,
  MemoryStore: true,
  OperationDeps: true,
};

describe('the types derived from the schemas', () => {
  it('have the shapes that INTERFACES.md commits to', () => {
    // The real check is the type of `parity` above, made by the compiler.
    expect(Object.values(parity).every((same) => same === true)).toBe(true);
    expect(Object.keys(parity)).toHaveLength(34);
  });
});
