import { corePackageName } from '@kronomind/core';

/**
 * The packages this one is built on. A placeholder export, so that the scaffold can prove
 * that a workspace package is imported by name. The first real export replaces it.
 */
export const graphRagBuiltOn: readonly string[] = [corePackageName];

export { annotateFact } from './annotate-fact.ts';
export type { ChangeFactInput, ChangeFactResult } from './change-fact.ts';
export { changeFact } from './change-fact.ts';
export type { CheckedField } from './check-for-secrets.ts';
export { checkForSecrets } from './check-for-secrets.ts';
export type { ExplainedAuditEntry, FactHistoryEntry, GetFactHistoryInput } from './get-fact-history.ts';
export { getFactHistory } from './get-fact-history.ts';
export type { GiveFeedbackDeps, GiveFeedbackInput } from './give-feedback.ts';
export { giveFeedback } from './give-feedback.ts';
export type { DueEntity, DueListResult, ListDueDeps } from './list-due.ts';
export { listDue } from './list-due.ts';
export type { PendingMergeProposal } from './list-pending-merge-proposals.ts';
export { listPendingMergeProposals } from './list-pending-merge-proposals.ts';
export type { PendingProposal } from './list-pending-proposals.ts';
export { listPendingProposals } from './list-pending-proposals.ts';
export type { RememberedFact } from './read-remembered-facts.ts';
export type { RecalledFact, RecallInput, RecallSettings } from './recall.ts';
export { DEFAULT_RECALL_SETTINGS, recall, recallWithSettings } from './recall.ts';
export type { RecordStructuredFactsInput } from './record-structured-facts.ts';
export { recordStructuredFacts } from './record-structured-facts.ts';
export type { RememberDeps, RememberInput, RememberResult, SkippedFact } from './remember.ts';
export { remember } from './remember.ts';
export type { SourceInput } from './source-input.ts';
export type { StructuredFactInput } from './structured-fact-input.ts';
