// What both stores' commits share: the audit action and target of each change, and the refusal
// that a commit throws to roll its transaction back.
import { type AuditAction, type AuditEntry, type Change, err, type Failure } from '@kronomind/core';

const ACTION_OF_CHANGE: {
  readonly [Kind in Exclude<
    Change['kind'],
    'purge_content' | 'decide_proposal' | 'decide_merge_proposal'
  >]: AuditAction;
} = {
  create_entity: 'entity.created',
  record_source: 'source.recorded',
  record_fact: 'fact.recorded',
  attach_source: 'fact.source_attached',
  invalidate_fact: 'fact.invalidated',
  adjust_confidence: 'fact.confidence_adjusted',
  record_feedback: 'feedback.recorded',
  merge_entities: 'entity.merged',
  undo_entity_merge: 'entity.merge_undone',
  record_verification: 'fact.verified',
  archive_fact: 'fact.archived',
  unarchive_fact: 'fact.unarchived',
  record_proposal: 'proposal.recorded',
  record_annotation: 'fact.annotated',
  record_merge_proposal: 'proposal.recorded',
};

/** What happened to the target of a change. A purge's action depends on what it purged. */
export function actionOf(change: Change): AuditAction {
  if (change.kind === 'purge_content')
    return change.targetKind === 'source' ? 'source.purged' : 'fact.purged';
  if (change.kind === 'decide_proposal' || change.kind === 'decide_merge_proposal')
    return change.decision === 'approved' ? 'proposal.approved' : 'proposal.rejected';
  return ACTION_OF_CHANGE[change.kind];
}

/** The row an audit entry of a change is about. */
export function targetOf(change: Change): {
  readonly targetKind: AuditEntry['targetKind'];
  readonly targetId: string;
} {
  switch (change.kind) {
    case 'create_entity':
      return { targetKind: 'entity', targetId: change.entity.id };
    case 'record_source':
      return { targetKind: 'source', targetId: change.source.id };
    case 'record_fact':
      return { targetKind: 'fact', targetId: change.fact.id };
    case 'attach_source':
    case 'invalidate_fact':
    case 'adjust_confidence':
      return { targetKind: 'fact', targetId: change.factId };
    case 'record_feedback':
      return { targetKind: 'feedback', targetId: change.feedback.id };
    case 'purge_content':
      return { targetKind: change.targetKind, targetId: change.targetId };
    case 'merge_entities':
      return { targetKind: 'entity', targetId: change.merge.fromEntityId };
    case 'undo_entity_merge':
      return { targetKind: 'entity', targetId: change.fromEntityId };
    case 'record_verification':
      return { targetKind: 'fact', targetId: change.verification.factId };
    case 'archive_fact':
    case 'unarchive_fact':
      return { targetKind: 'fact', targetId: change.factId };
    case 'record_proposal':
      return { targetKind: 'proposal', targetId: change.proposal.id };
    case 'record_annotation':
      return { targetKind: 'fact', targetId: change.annotation.factId };
    case 'record_merge_proposal':
      return { targetKind: 'proposal', targetId: change.proposal.id };
    case 'decide_merge_proposal':
      return { targetKind: 'proposal', targetId: change.proposalId };
    case 'decide_proposal':
      return { targetKind: 'proposal', targetId: change.proposalId };
    default: {
      const unhandled: never = change;
      return unhandled;
    }
  }
}

/** A refusal of one change. Thrown inside the transaction to roll it back, then returned. */
export class Refusal extends Error {
  readonly failure: Failure;
  constructor(failure: Failure) {
    super(failure.error.message);
    this.failure = failure;
  }
}

/** Refuses a change: throws inside the transaction, which rolls it back. */
export function refuse(...args: Parameters<typeof err>): never {
  throw new Refusal(err(...args));
}
