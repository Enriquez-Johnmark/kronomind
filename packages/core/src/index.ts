/**
 * The name of this package. A placeholder export, so that the other packages can import
 * `@kronomind/core` and the scaffold can prove the workspace resolves it. The first real
 * export replaces it.
 */
export const corePackageName = '@kronomind/core';

export type { ErrorCode, KronomindError, Failure, Result, Success } from './result.ts';
export { ERROR_CODES, err, ok } from './result.ts';
export type { Timestamp } from './timestamp.ts';
export { isCalendarDate, parseDateInput, TimestampSchema, toTimestamp } from './timestamp.ts';
export type { CalendarDay } from './calendar-day.ts';
export { calendarDayIn, DEFAULT_TIME_ZONE, isTimeZone } from './calendar-day.ts';
export type { AuditAction, AuditEntry, Operation, ReasonCode, Trigger } from './audit.ts';
export {
  AuditActionSchema,
  AuditEntrySchema,
  AuditTargetKindSchema,
  OperationSchema,
  ReasonCodeSchema,
  TriggerSchema,
} from './audit.ts';
export type { Change, ChangeSet, CommitReceipt } from './change-set.ts';
export { ChangeSchema, ChangeSetSchema, CommitReceiptSchema } from './change-set.ts';
export type { CorrectionPolicy, Domain, PredicateDefinition } from './domain.ts';
export { DomainSchema, PredicateDefinitionSchema } from './domain.ts';
export { chooseCorrectionPolicy } from './choose-correction-policy.ts';
export { describeValueRule, findValueProblem } from './value-rule.ts';
export type { Embedder } from './embedder.ts';
export type { EntityMerge } from './entity-merge.ts';
export { EntityMergeSchema } from './entity-merge.ts';
export type { ProposedChange } from './proposed-change.ts';
export { FactDraftSchema, ProposedChangeSchema } from './proposed-change.ts';
export type { FactUsage } from './fact-usage.ts';
export { FactUsageSchema } from './fact-usage.ts';
export type { FactVerification, VerificationMethod, VerificationOutcome } from './fact-verification.ts';
export { FactVerificationSchema } from './fact-verification.ts';
export type { Feedback, FeedbackSignal } from './feedback.ts';
export { FeedbackSchema, FeedbackSignalSchema } from './feedback.ts';
export type { FeedbackFollowUp, FeedbackResponder } from './feedback-responder.ts';
export type {
  Entity,
  EntityId,
  Fact,
  FactId,
  FactObject,
  FactWithSources,
  Namespace,
  Source,
  AccessLabel,
  Annotation,
  SourceId,
  TimeFilter,
} from './fact.ts';
export {
  EntityIdSchema,
  EntitySchema,
  FactIdSchema,
  FactObjectSchema,
  FactSchema,
  FactWithSourcesSchema,
  NamespaceSchema,
  SourceIdSchema,
  SourceSchema,
  AccessLabelSchema,
  AnnotationSchema,
  ANNOTATION_KINDS,
  PURGED_MARKER,
  TimeFilterSchema,
} from './fact.ts';
export type { LlmClient, LlmTask } from './llm-client.ts';
export type { ConflictJudge, ConflictJudgeInput, ConflictVerdict } from './conflict-judge.ts';
export { JUDGE_CANDIDATE_LIMIT } from './conflict-judge.ts';
export { normaliseEntityName } from './entity-name.ts';
export type { NameMentions } from './find-names-in-text.ts';
export { createNameFinder, textsOfProposal } from './find-names-in-text.ts';
export { createInMemoryStore } from './in-memory-store.ts';
export type { MemoryStore } from './memory-store.ts';
export type { OperationDeps } from './operation-deps.ts';
export type { ValidPeriod } from './valid-period.ts';
export { matchesTimeFilter, periodsOverlap } from './valid-period.ts';
export type { ReadAccess } from './read-access.ts';
export { canReadFact, canReadSource, readAccessOf } from './read-access.ts';
export type { EntityMergeProposal } from './entity-merge-proposal.ts';
export { EntityMergeProposalSchema } from './entity-merge-proposal.ts';
export type { ReadKind, ReadOutcome, ReadRecord } from './read-record.ts';
export { READ_KINDS, ReadOutcomeSchema, ReadRecordSchema } from './read-record.ts';
export { createFakeEmbedder } from './create-fake-embedder.ts';
export { createScriptedLlm } from './create-scripted-llm.ts';
export type { TestDepsOptions } from './create-test-deps.ts';
export { createTestCaller } from './create-test-caller.ts';
export { createTestDeps, TEST_DOMAIN, withPredicatePolicy } from './create-test-deps.ts';
export type {
  ChangeContext,
  FactDraft,
  NewEntity,
  NewFact,
  NewSource,
} from './operations/operation-inputs.ts';
export type { RecordFactsInput } from './operations/record-facts.ts';
export { recordFacts } from './operations/record-facts.ts';
export type { InvalidateFactInput } from './operations/invalidate-fact.ts';
export { invalidateFact } from './operations/invalidate-fact.ts';
export type { EndFactInput } from './operations/end-fact.ts';
export { endFact } from './operations/end-fact.ts';
export type { ReviseValidTimeInput, ValidTimeRevision } from './operations/revise-valid-time.ts';
export { reviseValidTime } from './operations/revise-valid-time.ts';
export type { AdjustConfidenceInput } from './operations/adjust-confidence.ts';
export { adjustConfidence } from './operations/adjust-confidence.ts';
export type { RecordFeedbackInput } from './operations/record-feedback.ts';
export { recordFeedback } from './operations/record-feedback.ts';
export type { RecordVerificationInput } from './operations/record-verification.ts';
export { recordVerification } from './operations/record-verification.ts';
export type { ListStaleFactsInput } from './operations/list-stale-facts.ts';
export { listStaleFacts } from './operations/list-stale-facts.ts';
export type { ListOrphanedFactsInput } from './operations/list-orphaned-facts.ts';
export { listOrphanedFacts } from './operations/list-orphaned-facts.ts';
export type { ArchiveFactsInput } from './operations/archive-facts.ts';
export { archiveFacts } from './operations/archive-facts.ts';
export type { UnarchiveFactInput } from './operations/unarchive-fact.ts';
export { unarchiveFact } from './operations/unarchive-fact.ts';
export type { ProposeChangeInput } from './operations/propose-change.ts';
export { proposeChange } from './operations/propose-change.ts';
export type { ProposeEntityMergeInput } from './operations/propose-entity-merge.ts';
export { proposeEntityMerge } from './operations/propose-entity-merge.ts';
export { approveEntityMergeProposal } from './operations/approve-entity-merge-proposal.ts';
export { rejectEntityMergeProposal } from './operations/reject-entity-merge-proposal.ts';
export type { RecordAnnotationInput } from './operations/record-annotation.ts';
export { recordAnnotation } from './operations/record-annotation.ts';
export type { DecideProposalInput } from './operations/decide-proposal-inputs.ts';
export { approveProposedChange } from './operations/approve-proposed-change.ts';
export { rejectProposedChange } from './operations/reject-proposed-change.ts';
export type { PurgeContentInput } from './operations/purge-content.ts';
export { purgeContent } from './operations/purge-content.ts';
export type { EntityPurgePlan, PlanEntityPurgeInput } from './operations/plan-entity-purge.ts';
export { planEntityPurge } from './operations/plan-entity-purge.ts';
export type { PurgeEntityInput } from './operations/purge-entity.ts';
export { purgeEntity } from './operations/purge-entity.ts';
export { readAllEntities } from './operations/read-all-entities.ts';
export type { MergeEntitiesInput } from './operations/merge-entities.ts';
export { mergeEntities } from './operations/merge-entities.ts';
export type { UndoEntityMergeInput } from './operations/undo-entity-merge.ts';
export { undoEntityMerge } from './operations/undo-entity-merge.ts';
export type { FindConflictCandidatesInput } from './operations/find-conflict-candidates.ts';
export { findConflictCandidates } from './operations/find-conflict-candidates.ts';
export type { UnfinishedEntities, UnfinishedEntity } from './operations/list-unfinished-entities.ts';
export { listUnfinishedEntities } from './operations/list-unfinished-entities.ts';
export { digestToken } from './digest-token.ts';
export type { Caller, CallerToken } from './caller.ts';
export { CallerSchema, CallerTokenSchema } from './caller.ts';
