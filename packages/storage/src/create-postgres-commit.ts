import {
  type AuditEntry,
  type Change,
  type ChangeSet,
  ChangeSetSchema,
  type CommitReceipt,
  err,
  type Fact,
  normaliseEntityName,
  ok,
  PURGED_MARKER,
  type Result,
} from '@kronomind/core';
import type pg from 'pg';
import { auditEntryOf } from './audit-entry-of-change.ts';
import { Refusal, refuse } from './refusal.ts';
import type { EmbeddingModel } from './embedding-model.ts';
import { isUniqueViolation } from './is-unique-violation.ts';
import { LATEST_CONFIDENCE, resolvedEntityId, sameEntityIds } from './postgres-sql-fragments.ts';
import { postgresStatement, queryRows, runStatement, toVectorText } from './postgres-statement.ts';

type FactStateRow = {
  readonly created_at: string;
  readonly invalidated_at: string | null;
  readonly superseded_by_fact_id: string | null;
};

type ObjectRow = {
  readonly subject_entity_id: string;
  readonly predicate: string;
  readonly object_entity_id: string | null;
  readonly object_value: string | null;
  readonly object_unit: string | null;
};

/** A statement of the commit, named with the prefix that keeps its name apart from the reads'. */
const commitStatement = (name: string, sql: string) => postgresStatement(`c_${name}`, sql);

const STATEMENTS = {
  lockNamespace: commitStatement(
    'lock_namespace',
    'SELECT pg_advisory_xact_lock(hashtextextended(@namespace, 0))',
  ),
  insertEntity: commitStatement(
    'insert_entity',
    `INSERT INTO entity (id, namespace, type, name, name_key, created_at)
     VALUES (@id, @namespace, @type, @name, @nameKey, @createdAt)`,
  ),
  insertSource: commitStatement(
    'insert_source',
    `INSERT INTO source (id, namespace, kind, locator, version, content, content_hash, observed_at, created_at,
                         access_label)
     VALUES (@id, @namespace, @kind, @locator, @version, @content, @contentHash, @observedAt, @createdAt,
             @accessLabel)`,
  ),
  insertFact: commitStatement(
    'insert_fact',
    `INSERT INTO fact (id, namespace, subject_entity_id, predicate, object_entity_id, object_value,
                       object_unit, statement, confidence, valid_from, valid_to, created_at)
     VALUES (@id, @namespace, @subjectEntityId, @predicate, @objectEntityId, @objectValue,
             @objectUnit, @statement, @confidence, @validFrom, @validTo, @createdAt)`,
  ),
  insertFactSource: commitStatement(
    'insert_fact_source',
    'INSERT INTO fact_source (fact_id, source_id) VALUES (@factId, @sourceId)',
  ),
  insertEmbedding: commitStatement(
    'insert_embedding',
    `INSERT INTO fact_embedding (fact_id, model, dimensions, embedding)
     VALUES (@factId, @model, @dimensions, @embedding::vector)`,
  ),
  copyEmbedding: commitStatement(
    'copy_embedding',
    `INSERT INTO fact_embedding (fact_id, model, dimensions, embedding)
     SELECT @factId, e.model, e.dimensions, e.embedding
     FROM fact_embedding e JOIN fact f ON f.id = e.fact_id
     WHERE f.id = @copyFromFactId AND f.namespace = @namespace`,
  ),
  invalidateFact: commitStatement(
    'invalidate_fact',
    `UPDATE fact SET invalidated_at = @invalidatedAt, superseded_by_fact_id = @supersededByFactId
     WHERE id = @id AND namespace = @namespace AND invalidated_at IS NULL`,
  ),
  // Each lookup filters on the namespace, except those that ask whether an identifier is used at
  // all: identifiers are unique across namespaces.
  isEntityIdUsed: commitStatement('is_entity_id_used', 'SELECT 1 FROM entity WHERE id = @id'),
  isSourceIdUsed: commitStatement('is_source_id_used', 'SELECT 1 FROM source WHERE id = @id'),
  isFactIdUsed: commitStatement('is_fact_id_used', 'SELECT 1 FROM fact WHERE id = @id'),
  hasEntityNamed: commitStatement(
    'has_entity_named',
    'SELECT 1 FROM entity WHERE namespace = @namespace AND type = @type AND name_key = @nameKey',
  ),
  hasEntity: commitStatement(
    'has_entity',
    'SELECT 1 FROM entity WHERE id = @id AND namespace = @namespace AND purged_at IS NULL',
  ),
  hasSource: commitStatement('has_source', 'SELECT 1 FROM source WHERE id = @id AND namespace = @namespace'),
  hasFactSource: commitStatement(
    'has_fact_source',
    'SELECT 1 FROM fact_source WHERE fact_id = @factId AND source_id = @sourceId',
  ),
  factState: commitStatement(
    'fact_state',
    'SELECT created_at, invalidated_at, superseded_by_fact_id FROM fact WHERE id = @id AND namespace = @namespace',
  ),
  // The single-value rule: other live facts with the same subject and predicate whose valid
  // period overlaps. A missing bound is open, and periods that only touch do not overlap.
  overlapping: commitStatement(
    'overlapping',
    `SELECT o.id FROM fact o
     WHERE o.namespace = @namespace AND o.subject_entity_id IN (${sameEntityIds('@subject')}) AND o.predicate = @predicate
       AND o.invalidated_at IS NULL AND o.id <> @id
       AND (o.valid_from IS NULL OR @validTo::timestamptz IS NULL OR o.valid_from < @validTo::timestamptz)
       AND (@validFrom::timestamptz IS NULL OR o.valid_to IS NULL OR @validFrom::timestamptz < o.valid_to)
     ORDER BY o.id COLLATE "C"`,
  ),
  object: commitStatement(
    'object_of_fact',
    `SELECT subject_entity_id, predicate, object_entity_id, object_value, object_unit
     FROM fact WHERE id = @id AND namespace = @namespace`,
  ),
  insertConfidence: commitStatement(
    'insert_confidence',
    'INSERT INTO fact_confidence (fact_id, confidence, adjusted_at) VALUES (@factId, @confidence, @adjustedAt)',
  ),
  latestConfidence: commitStatement(
    'latest_confidence',
    `SELECT ${LATEST_CONFIDENCE} AS confidence FROM fact f WHERE f.id = @id AND f.namespace = @namespace`,
  ),
  insertFeedback: commitStatement(
    'insert_feedback',
    `INSERT INTO feedback (id, namespace, fact_id, signal, trigger, source_id, recorded_at)
     VALUES (@id, @namespace, @factId, @signal, @trigger, @sourceId, @recordedAt)`,
  ),
  isFeedbackIdUsed: commitStatement('is_feedback_id_used', 'SELECT 1 FROM feedback WHERE id = @id'),
  insertVerification: commitStatement(
    'insert_verification',
    `INSERT INTO fact_verification (id, namespace, fact_id, outcome, method, verified_at)
     VALUES (@id, @namespace, @factId, @outcome, @method, @verifiedAt)`,
  ),
  isVerificationIdUsed: commitStatement(
    'is_verification_id_used',
    'SELECT 1 FROM fact_verification WHERE id = @id',
  ),
  insertArchive: commitStatement(
    'insert_archive',
    'INSERT INTO fact_archive (id, namespace, fact_id, archived_at) VALUES (@id, @namespace, @factId, @archivedAt)',
  ),
  isArchiveIdUsed: commitStatement('is_archive_id_used', 'SELECT 1 FROM fact_archive WHERE id = @id'),
  openArchive: commitStatement(
    'open_archive',
    'SELECT id FROM fact_archive WHERE fact_id = @factId AND namespace = @namespace AND unarchived_at IS NULL',
  ),
  closeArchive: commitStatement(
    'close_archive',
    'UPDATE fact_archive SET unarchived_at = @unarchivedAt WHERE id = @id AND namespace = @namespace',
  ),
  factPurgedAt: commitStatement(
    'fact_purged_at',
    'SELECT purged_at FROM fact WHERE id = @id AND namespace = @namespace',
  ),
  sourcePurgedAt: commitStatement(
    'source_purged_at',
    'SELECT purged_at FROM source WHERE id = @id AND namespace = @namespace',
  ),
  // The triggers of the baseline permit exactly these two updates; the keyword column empties itself.
  purgeFact: commitStatement(
    'purge_fact',
    `UPDATE fact SET statement = @marker,
       object_value = CASE WHEN object_value IS NULL THEN NULL ELSE @marker END, object_unit = NULL,
       purged_at = @purgedAt
     WHERE id = @id AND namespace = @namespace AND purged_at IS NULL`,
  ),
  removeVector: commitStatement('remove_vector', 'DELETE FROM fact_embedding WHERE fact_id = @id'),
  purgeSource: commitStatement(
    'purge_source',
    `UPDATE source SET content = CASE WHEN content IS NULL THEN NULL ELSE @marker END,
       content_hash = NULL, locator = NULL, purged_at = @purgedAt
     WHERE id = @id AND namespace = @namespace AND purged_at IS NULL`,
  ),
  entityPurgedAt: commitStatement(
    'entity_purged_at',
    'SELECT purged_at FROM entity WHERE id = @id AND namespace = @namespace',
  ),
  unpurgedFactsOfEntity: commitStatement(
    'unpurged_facts_of_entity',
    `SELECT id FROM fact
     WHERE namespace = @namespace AND (subject_entity_id = @id OR object_entity_id = @id) AND purged_at IS NULL
     ORDER BY seq`,
  ),
  // The twenty-first migration's trigger permits exactly this update: the key becomes one no name has.
  purgeEntity: commitStatement(
    'purge_entity',
    `UPDATE entity SET name = @marker::text, name_key = @marker::text || ' ' || id, purged_at = @purgedAt
     WHERE id = @id AND namespace = @namespace AND purged_at IS NULL`,
  ),
  // A proposal's new fact quotes its source: its statement, its value when the object is a value,
  // and the names of the entities it would create become the marker when that source is purged
  // (Q-85, FL-154).
  purgeProposalsOfSource: commitStatement(
    'purge_proposals_of_source',
    `UPDATE proposed_change SET new_fact = jsonb_set(
       CASE WHEN new_fact #>> '{fact,object,kind}' = 'value'
         THEN jsonb_set(jsonb_set(new_fact, '{fact,statement}', to_jsonb(@marker::text)),
                        '{fact,object,value}', to_jsonb(@marker::text))
         ELSE jsonb_set(new_fact, '{fact,statement}', to_jsonb(@marker::text)) END,
       '{newEntities}',
       (SELECT COALESCE(jsonb_agg(jsonb_set(e.entity, '{name}', to_jsonb(@marker::text)) ORDER BY e.place), '[]'::jsonb)
        FROM jsonb_array_elements(new_fact -> 'newEntities') WITH ORDINALITY AS e(entity, place)))
     WHERE source_id = @id AND namespace = @namespace AND new_fact IS NOT NULL`,
  ),
  insertMerge: commitStatement(
    'insert_merge',
    `INSERT INTO entity_merge (id, namespace, from_entity_id, into_entity_id, merged_at, undone_at)
     VALUES (@id, @namespace, @fromEntityId, @intoEntityId, @mergedAt, @undoneAt)`,
  ),
  isMergeIdUsed: commitStatement('is_merge_id_used', 'SELECT 1 FROM entity_merge WHERE id = @id'),
  isMergedFrom: commitStatement(
    'is_merged_from',
    'SELECT 1 FROM entity_merge WHERE namespace = @namespace AND from_entity_id = @fromEntityId AND undone_at IS NULL',
  ),
  resolved: commitStatement('resolved_entity', `SELECT ${resolvedEntityId('@id')} AS id`),
  // Live facts of the two entities, each with everything merged into it, that disagree for a
  // single-valued predicate: different objects as stored, overlapping valid periods.
  mergeConflicts: commitStatement(
    'merge_conflicts',
    `SELECT a.id AS a, b.id AS b FROM fact a JOIN fact b ON b.predicate = a.predicate
     WHERE a.namespace = @namespace AND b.namespace = @namespace
       AND a.invalidated_at IS NULL AND b.invalidated_at IS NULL
       AND a.predicate = ANY (@predicates::text[])
       AND a.subject_entity_id IN (${sameEntityIds('@fromEntityId')})
       AND b.subject_entity_id IN (${sameEntityIds('@intoEntityId')})
       AND NOT (a.object_entity_id IS NOT DISTINCT FROM b.object_entity_id
                AND a.object_value IS NOT DISTINCT FROM b.object_value
                AND a.object_unit IS NOT DISTINCT FROM b.object_unit)
       AND (a.valid_from IS NULL OR b.valid_to IS NULL OR a.valid_from < b.valid_to)
       AND (b.valid_from IS NULL OR a.valid_to IS NULL OR b.valid_from < a.valid_to)`,
  ),
  merge: commitStatement(
    'merge_by_id',
    'SELECT from_entity_id, undone_at FROM entity_merge WHERE id = @id AND namespace = @namespace',
  ),
  undoMerge: commitStatement(
    'undo_merge',
    'UPDATE entity_merge SET undone_at = @undoneAt WHERE id = @id AND namespace = @namespace AND undone_at IS NULL',
  ),
  insertProposal: commitStatement(
    'insert_proposal',
    `INSERT INTO proposed_change (id, namespace, stored_fact_id, kind, changed_at, new_fact, source_id,
                                  reason_code, proposed_at, state, decided_at)
     VALUES (@id, @namespace, @storedFactId, @kind, @changedAt, @newFact::jsonb, @sourceId,
             @reasonCode, @proposedAt, 'pending', NULL)`,
  ),
  isProposalIdUsed: commitStatement('is_proposal_id_used', 'SELECT 1 FROM proposed_change WHERE id = @id'),
  insertAnnotation: commitStatement(
    'insert_annotation',
    `INSERT INTO annotation (id, namespace, fact_id, kind, source_id, created_at)
     VALUES (@id, @namespace, @factId, @kind, @sourceId, @createdAt)`,
  ),
  isAnnotationIdUsed: commitStatement('is_annotation_id_used', 'SELECT 1 FROM annotation WHERE id = @id'),
  insertMergeProposal: commitStatement(
    'insert_merge_proposal',
    `INSERT INTO proposed_entity_merge (id, namespace, from_entity_id, into_entity_id, reason_code, proposed_at,
                                        state, decided_at)
     VALUES (@id, @namespace, @fromEntityId, @intoEntityId, @reasonCode, @proposedAt, 'pending', NULL)`,
  ),
  isMergeProposalIdUsed: commitStatement(
    'is_merge_proposal_id_used',
    'SELECT 1 FROM proposed_entity_merge WHERE id = @id',
  ),
  isPairProposed: commitStatement(
    'is_pair_proposed',
    `SELECT 1 FROM proposed_entity_merge WHERE namespace = @namespace
       AND ((from_entity_id = @first AND into_entity_id = @second) OR (from_entity_id = @second AND into_entity_id = @first))`,
  ),
  mergeProposalState: commitStatement(
    'merge_proposal_state',
    'SELECT state, proposed_at FROM proposed_entity_merge WHERE id = @id AND namespace = @namespace',
  ),
  decideMergeProposal: commitStatement(
    'decide_merge_proposal',
    `UPDATE proposed_entity_merge SET state = @state, decided_at = @decidedAt
     WHERE id = @id AND namespace = @namespace AND state = 'pending'`,
  ),
  proposalState: commitStatement(
    'proposal_state',
    'SELECT state, proposed_at FROM proposed_change WHERE id = @id AND namespace = @namespace',
  ),
  decideProposal: commitStatement(
    'decide_proposal',
    `UPDATE proposed_change SET state = @state, decided_at = @decidedAt
     WHERE id = @id AND namespace = @namespace AND state = 'pending'`,
  ),
  callerOfNamespace: commitStatement(
    'caller_of_namespace',
    'SELECT 1 FROM caller WHERE id = @callerId AND namespace = @namespace',
  ),
  insertChangeSetCaller: commitStatement(
    'insert_change_set_caller',
    `INSERT INTO change_set_caller (operation_id, namespace, caller_id)
     VALUES (@operationId, @namespace, @callerId)`,
  ),
  insertAuditEntry: commitStatement(
    'insert_audit_entry',
    `INSERT INTO audit_log (namespace, operation_id, operation, action, target_kind, target_id,
                            trigger, reason_code, source_id, detail, occurred_at)
     VALUES (@namespace, @operationId, @operation, @action, @targetKind, @targetId,
             @trigger, @reasonCode, @sourceId, @detail::jsonb, @occurredAt)`,
  ),
} as const;

const PURGED_AT_OF_TARGET = {
  source: STATEMENTS.sourcePurgedAt,
  fact: STATEMENTS.factPurgedAt,
  entity: STATEMENTS.entityPurgedAt,
} as const;

/**
 * Builds the `commit` of a Postgres store (ADR 0040): one transaction on one client of the pool,
 * which first takes the lock on the change set's namespace, then applies every change and checks
 * every rule as the SQLite store does, and writes every row, or none.
 */
export function createPostgresCommit(
  pool: pg.Pool,
  embeddingModel: EmbeddingModel,
): (changeSet: ChangeSet) => Promise<Result<CommitReceipt>> {
  return async (given) => {
    const parsed = ChangeSetSchema.safeParse(given);
    if (!parsed.success) {
      const reasons = parsed.error.issues.map((issue) => issue.message).join(' ');
      return err('invalid_input', `The change set is not valid. ${reasons}`);
    }
    const changeSet = parsed.data;
    let client: pg.PoolClient;
    try {
      client = await pool.connect();
    } catch (cause) {
      const reason = cause instanceof Error ? cause.message : String(cause);
      return err('storage_failed', `The commit could not reach the database. ${reason}`, { cause });
    }
    try {
      await client.query('BEGIN');
      await queryRows(client, STATEMENTS.lockNamespace, { namespace: changeSet.namespace });
      await applyChangeSet({ client, changeSet, embeddingModel });
      await client.query('COMMIT');
      return ok({ operationId: changeSet.operationId, auditEntryCount: changeSet.changes.length });
    } catch (cause) {
      await client.query('ROLLBACK').catch(() => {});
      if (cause instanceof Refusal) return cause.failure;
      const reason = cause instanceof Error ? cause.message : String(cause);
      // Another namespace's commit took the identifier between this commit's check and its insert.
      if (isUniqueViolation(cause)) {
        return err('already_exists', `The commit was rolled back: an identifier is already used. ${reason}`);
      }
      return err('storage_failed', `The commit was rolled back and nothing was written. ${reason}`, {
        cause,
      });
    } finally {
      client.release();
    }
  };
}

/** Whether a lookup statement finds a row. */
async function found(
  client: pg.PoolClient,
  statement: (typeof STATEMENTS)[keyof typeof STATEMENTS],
  values: Record<string, unknown>,
) {
  return (await queryRows(client, statement, values)).length > 0;
}

/** What one commit works with: its client, inside its transaction, its change set, and the model of its vectors. */
type CommitScope = {
  readonly client: pg.PoolClient;
  readonly changeSet: ChangeSet;
  readonly embeddingModel: EmbeddingModel;
};

/** Applies every change, checks the rules made on the result, and writes the caller and the audit entries. */
async function applyChangeSet(scope: CommitScope): Promise<void> {
  const { client, changeSet } = scope;
  const details: AuditEntry['detail'][] = [];
  for (const change of changeSet.changes) details.push(await applyChange(scope, change));
  await refuseSingleValueConflict(client, changeSet);
  await recordCaller(client, changeSet);
  // The audit entries are written after the rows, in the order of the changes: an entry points to
  // the explaining source, which a later change of the same change set may record.
  for (const [index, change] of changeSet.changes.entries()) {
    const detail = details[index] ?? null;
    await runStatement(client, STATEMENTS.insertAuditEntry, {
      namespace: changeSet.namespace,
      operationId: changeSet.operationId,
      operation: changeSet.operation,
      ...auditEntryOf(change),
      trigger: changeSet.trigger,
      reasonCode: changeSet.reasonCode,
      sourceId: changeSet.explainedBySourceId,
      detail: detail === null ? null : JSON.stringify(detail),
      occurredAt: changeSet.occurredAt,
    });
  }
}

/** Stores the caller of the change set once (ADR 0038), refusing one that is not of its namespace. */
async function recordCaller(
  client: pg.PoolClient,
  { callerId, namespace, operationId }: ChangeSet,
): Promise<void> {
  if (callerId === null) return;
  if (!(await found(client, STATEMENTS.callerOfNamespace, { callerId, namespace }))) {
    refuse('not_found', `No caller ${callerId} in this namespace.`);
  }
  await runStatement(client, STATEMENTS.insertChangeSetCaller, { operationId, namespace, callerId });
}

/**
 * The single-value rule, checked on the result of the change set, inside its transaction: no
 * fact it recorded for a single-valued predicate, and left live, may overlap another live fact
 * with the same subject and predicate.
 */
async function refuseSingleValueConflict(client: pg.PoolClient, changeSet: ChangeSet): Promise<void> {
  for (const change of changeSet.changes) {
    if (change.kind !== 'record_fact' || !change.singleValued) continue;
    const { fact } = change;
    const [state] = await queryRows<FactStateRow>(client, STATEMENTS.factState, {
      id: fact.id,
      namespace: changeSet.namespace,
    });
    if (state?.invalidated_at !== null) continue;
    const overlapping = await queryRows<{ id: string }>(client, STATEMENTS.overlapping, {
      id: fact.id,
      namespace: changeSet.namespace,
      subject: fact.subjectEntityId,
      predicate: fact.predicate,
      validFrom: fact.validFrom,
      validTo: fact.validTo,
    });
    if (overlapping.length > 0) {
      const ids = overlapping.map((row) => row.id);
      refuse(
        'conflict',
        `The fact ${fact.id} overlaps in valid time with ${ids.join(', ')}, for the single-valued predicate "${fact.predicate}". End or invalidate the stored fact first.`,
        { relatedFactIds: ids },
      );
    }
  }
}

/**
 * The fact that a recorded fact is a revised copy of, if any: a fact stored before this commit
 * that a change of the same change set invalidates with a supersession link to the recorded one,
 * and that has the same subject, predicate and object. The same rule as the other two stores.
 */
async function findRevisedFactId({ client, changeSet }: CommitScope, recorded: Fact): Promise<string | null> {
  const recordedHere = new Set(
    changeSet.changes.flatMap((change) => (change.kind === 'record_fact' ? [change.fact.id] : [])),
  );
  for (const change of changeSet.changes) {
    if (change.kind !== 'invalidate_fact' || change.supersededByFactId !== recorded.id) continue;
    if (recordedHere.has(change.factId)) continue;
    const [stored] = await queryRows<ObjectRow>(client, STATEMENTS.object, {
      id: change.factId,
      namespace: changeSet.namespace,
    });
    if (
      stored !== undefined &&
      stored.subject_entity_id === recorded.subjectEntityId &&
      stored.predicate === recorded.predicate &&
      stored.object_entity_id === (recorded.object.kind === 'entity' ? recorded.object.entityId : null) &&
      stored.object_value === (recorded.object.kind === 'value' ? recorded.object.value : null) &&
      stored.object_unit === (recorded.object.kind === 'value' ? (recorded.object.unit ?? null) : null)
    ) {
      return change.factId;
    }
  }
  return null;
}

/** Reads a fact that a change is about to touch, refusing one that is missing or not live. */
async function requireLiveFact({ client, changeSet }: CommitScope, factId: string): Promise<FactStateRow> {
  const { namespace } = changeSet;
  const [state] = await queryRows<FactStateRow>(client, STATEMENTS.factState, { id: factId, namespace });
  if (state === undefined) return refuse('not_found', `The fact ${factId} does not exist.`);
  if (state.invalidated_at !== null) {
    const superseded = state.superseded_by_fact_id;
    return refuse(
      'already_invalidated',
      superseded === null
        ? `The fact ${factId} was invalidated and nothing superseded it.`
        : `The fact ${factId} was invalidated and superseded by ${superseded}. Use that fact.`,
      { relatedFactIds: superseded === null ? [] : [superseded] },
    );
  }
  return state;
}

/** Writes the rows of one change and returns the detail of its audit entry. */
async function applyChange(scope: CommitScope, change: Change): Promise<AuditEntry['detail']> {
  const { client, changeSet, embeddingModel } = scope;
  const { namespace } = changeSet;
  const factExists = async (id: string) => found(client, STATEMENTS.factState, { id, namespace });
  const sourceExists = async (id: string) => found(client, STATEMENTS.hasSource, { id, namespace });
  const entityExists = async (id: string) => found(client, STATEMENTS.hasEntity, { id, namespace });
  switch (change.kind) {
    case 'create_entity': {
      const { entity } = change;
      const nameKey = normaliseEntityName(entity.name);
      if (await found(client, STATEMENTS.isEntityIdUsed, { id: entity.id })) {
        refuse('already_exists', `The identifier ${entity.id} is already used by an entity.`);
      }
      if (await found(client, STATEMENTS.hasEntityNamed, { namespace, type: entity.type, nameKey })) {
        refuse(
          'already_exists',
          `An entity of type "${entity.type}" named "${entity.name}" already exists. Read it with findEntities and use it.`,
        );
      }
      await runStatement(client, STATEMENTS.insertEntity, { ...entity, nameKey });
      return null;
    }
    case 'record_source':
      if (await found(client, STATEMENTS.isSourceIdUsed, { id: change.source.id })) {
        refuse('already_exists', `The identifier ${change.source.id} is already used by a source.`);
      }
      await runStatement(client, STATEMENTS.insertSource, { ...change.source });
      return null;
    case 'record_fact': {
      const { fact } = change;
      if (await found(client, STATEMENTS.isFactIdUsed, { id: fact.id })) {
        refuse('already_exists', `The identifier ${fact.id} is already used by a fact.`);
      }
      if (!(await entityExists(fact.subjectEntityId))) {
        refuse('not_found', `The subject entity ${fact.subjectEntityId} of fact ${fact.id} does not exist.`);
      }
      if (fact.object.kind === 'entity' && !(await entityExists(fact.object.entityId))) {
        refuse('not_found', `The object entity ${fact.object.entityId} of fact ${fact.id} does not exist.`);
      }
      for (const sourceId of change.sourceIds) {
        if (!(await sourceExists(sourceId))) {
          refuse('not_found', `The source ${sourceId} of fact ${fact.id} does not exist.`);
        }
      }
      // Read before the fact is written, while the fact it revises is still as it was.
      const revisesFactId = await findRevisedFactId(scope, fact);
      await runStatement(client, STATEMENTS.insertFact, {
        id: fact.id,
        namespace: fact.namespace,
        subjectEntityId: fact.subjectEntityId,
        predicate: fact.predicate,
        objectEntityId: fact.object.kind === 'entity' ? fact.object.entityId : null,
        objectValue: fact.object.kind === 'value' ? fact.object.value : null,
        objectUnit: fact.object.kind === 'value' ? (fact.object.unit ?? null) : null,
        statement: fact.statement,
        confidence: fact.confidence,
        validFrom: fact.validFrom,
        validTo: fact.validTo,
        createdAt: fact.createdAt,
      });
      for (const sourceId of change.sourceIds) {
        await runStatement(client, STATEMENTS.insertFactSource, { factId: fact.id, sourceId });
      }
      if (change.embedding instanceof Float32Array) {
        if (change.embedding.length !== embeddingModel.dimensions) {
          refuse(
            'embedding_model_mismatch',
            `The vector of fact ${fact.id} has ${change.embedding.length} dimensions, but this memory holds vectors of ${embeddingModel.dimensions}.`,
          );
        }
        await runStatement(client, STATEMENTS.insertEmbedding, {
          factId: fact.id,
          model: embeddingModel.model,
          dimensions: embeddingModel.dimensions,
          embedding: toVectorText(change.embedding),
        });
      } else {
        const { copyFromFactId } = change.embedding;
        const copied = await runStatement(client, STATEMENTS.copyEmbedding, {
          factId: fact.id,
          copyFromFactId,
          namespace,
        });
        if (copied !== 1) {
          refuse('not_found', `The fact ${copyFromFactId}, whose vector was to be copied, does not exist.`);
        }
      }
      return revisesFactId === null ? null : { revisesFactId };
    }
    case 'attach_source':
      await requireLiveFact(scope, change.factId);
      if (!(await sourceExists(change.sourceId)))
        refuse('not_found', `The source ${change.sourceId} does not exist.`);
      if (
        await found(client, STATEMENTS.hasFactSource, { factId: change.factId, sourceId: change.sourceId })
      ) {
        refuse(
          'already_exists',
          `The source ${change.sourceId} is already attached to fact ${change.factId}.`,
        );
      }
      await runStatement(client, STATEMENTS.insertFactSource, {
        factId: change.factId,
        sourceId: change.sourceId,
      });
      return { sourceId: change.sourceId };
    case 'invalidate_fact': {
      const state = await requireLiveFact(scope, change.factId);
      if (change.supersededByFactId === change.factId) {
        refuse('invalid_input', `The fact ${change.factId} cannot supersede itself.`);
      }
      if (change.supersededByFactId !== null && !(await factExists(change.supersededByFactId))) {
        refuse('not_found', `The superseding fact ${change.supersededByFactId} does not exist.`);
      }
      if (changeSet.occurredAt < state.created_at) {
        refuse('invalid_input', `The fact ${change.factId} cannot be invalidated before it was recorded.`);
      }
      await runStatement(client, STATEMENTS.invalidateFact, {
        id: change.factId,
        namespace,
        invalidatedAt: changeSet.occurredAt,
        supersededByFactId: change.supersededByFactId,
      });
      return { supersededByFactId: change.supersededByFactId };
    }
    case 'adjust_confidence': {
      await requireLiveFact(scope, change.factId);
      const [previous] = await queryRows<{ confidence: number }>(client, STATEMENTS.latestConfidence, {
        id: change.factId,
        namespace,
      });
      await runStatement(client, STATEMENTS.insertConfidence, {
        factId: change.factId,
        confidence: change.confidence,
        adjustedAt: changeSet.occurredAt,
      });
      return { previousConfidence: previous?.confidence ?? null, confidence: change.confidence };
    }
    case 'record_feedback': {
      const { feedback } = change;
      if (await found(client, STATEMENTS.isFeedbackIdUsed, { id: feedback.id })) {
        refuse('already_exists', `The identifier ${feedback.id} is already used by feedback.`);
      }
      // Feedback on an invalidated fact is kept: a fact recalled with a past known-at date can be one.
      if (!(await factExists(feedback.factId)))
        refuse('not_found', `The fact ${feedback.factId} does not exist.`);
      if (feedback.sourceId !== null && !(await sourceExists(feedback.sourceId))) {
        refuse('not_found', `The source ${feedback.sourceId} of feedback ${feedback.id} does not exist.`);
      }
      await runStatement(client, STATEMENTS.insertFeedback, { ...feedback });
      return { factId: feedback.factId };
    }
    case 'merge_entities': {
      const { merge } = change;
      for (const entityId of [merge.fromEntityId, merge.intoEntityId]) {
        if (!(await entityExists(entityId))) refuse('not_found', `The entity ${entityId} does not exist.`);
      }
      if (merge.fromEntityId === merge.intoEntityId)
        refuse('invalid_input', 'An entity cannot be merged with itself.');
      if (await found(client, STATEMENTS.isMergeIdUsed, { id: merge.id })) {
        refuse('already_exists', `The identifier ${merge.id} is already used by a merge.`);
      }
      if (await found(client, STATEMENTS.isMergedFrom, { namespace, fromEntityId: merge.fromEntityId })) {
        refuse('already_exists', `The entity ${merge.fromEntityId} is already merged into another.`);
      }
      const [resolved] = await queryRows<{ id: string | null }>(client, STATEMENTS.resolved, {
        namespace,
        id: merge.intoEntityId,
      });
      if (resolved?.id === merge.fromEntityId) {
        refuse(
          'invalid_input',
          `Merging ${merge.fromEntityId} into ${merge.intoEntityId} would make a cycle of merges.`,
        );
      }
      // Inside the commit's transaction, so that a fact another commit records meanwhile is seen.
      const conflicts = await queryRows<{ a: string; b: string }>(client, STATEMENTS.mergeConflicts, {
        namespace,
        fromEntityId: merge.fromEntityId,
        intoEntityId: merge.intoEntityId,
        predicates: change.singleValuedPredicates,
      });
      if (conflicts.length > 0) {
        const ids = [...new Set(conflicts.flatMap((row) => [row.a, row.b]))].sort();
        refuse(
          'conflict',
          `Merging ${merge.fromEntityId} into ${merge.intoEntityId} would give one entity different values at once: ${ids.join(', ')}.`,
          { relatedFactIds: ids },
        );
      }
      await runStatement(client, STATEMENTS.insertMerge, { ...merge });
      return { intoEntityId: merge.intoEntityId, mergeId: merge.id };
    }
    case 'undo_entity_merge': {
      const [known] = await queryRows<{ from_entity_id: string; undone_at: string | null }>(
        client,
        STATEMENTS.merge,
        {
          id: change.mergeId,
          namespace,
        },
      );
      if (known === undefined || known.from_entity_id !== change.fromEntityId) {
        refuse('not_found', `No merge ${change.mergeId} in this namespace.`);
      }
      if (known.undone_at !== null)
        refuse('already_exists', `The merge ${change.mergeId} was already undone.`);
      await runStatement(client, STATEMENTS.undoMerge, {
        id: change.mergeId,
        namespace,
        undoneAt: changeSet.occurredAt,
      });
      return { mergeId: change.mergeId };
    }
    case 'archive_fact': {
      await requireLiveFact(scope, change.factId);
      if (await found(client, STATEMENTS.isArchiveIdUsed, { id: change.archiveId })) {
        refuse('already_exists', `The identifier ${change.archiveId} is already used by an archiving.`);
      }
      if (await found(client, STATEMENTS.openArchive, { factId: change.factId, namespace })) {
        refuse('already_exists', `The fact ${change.factId} is already archived.`);
      }
      await runStatement(client, STATEMENTS.insertArchive, {
        id: change.archiveId,
        namespace,
        factId: change.factId,
        archivedAt: changeSet.occurredAt,
      });
      return { archiveId: change.archiveId };
    }
    case 'unarchive_fact': {
      if (!(await factExists(change.factId)))
        refuse('not_found', `The fact ${change.factId} does not exist.`);
      const [open] = await queryRows<{ id: string }>(client, STATEMENTS.openArchive, {
        factId: change.factId,
        namespace,
      });
      if (open === undefined) refuse('already_exists', `The fact ${change.factId} is not archived.`);
      await runStatement(client, STATEMENTS.closeArchive, {
        id: open.id,
        namespace,
        unarchivedAt: changeSet.occurredAt,
      });
      return { archiveId: open.id };
    }
    case 'record_verification': {
      const { verification } = change;
      if (await found(client, STATEMENTS.isVerificationIdUsed, { id: verification.id })) {
        refuse('already_exists', `The identifier ${verification.id} is already used by a verification.`);
      }
      await requireLiveFact(scope, verification.factId);
      await runStatement(client, STATEMENTS.insertVerification, { ...verification });
      return { verificationId: verification.id };
    }
    case 'purge_content': {
      const { targetKind, targetId } = change;
      const statement = PURGED_AT_OF_TARGET[targetKind];
      const [state] = await queryRows<{ purged_at: string | null }>(client, statement, {
        id: targetId,
        namespace,
      });
      if (state === undefined) refuse('not_found', `The ${targetKind} ${targetId} does not exist.`);
      if (state.purged_at !== null)
        refuse('invalid_input', `The ${targetKind} ${targetId} is already purged.`);
      const values = { id: targetId, namespace, marker: PURGED_MARKER, purgedAt: changeSet.occurredAt };
      if (targetKind === 'source') {
        await runStatement(client, STATEMENTS.purgeSource, values);
        await runStatement(client, STATEMENTS.purgeProposalsOfSource, {
          id: targetId,
          namespace,
          marker: PURGED_MARKER,
        });
        return null;
      }
      if (targetKind === 'entity') {
        const remaining = await queryRows<{ id: string }>(client, STATEMENTS.unpurgedFactsOfEntity, {
          id: targetId,
          namespace: changeSet.namespace,
        });
        if (remaining.length > 0) {
          refuse('conflict', `The entity ${targetId} still has facts that are not purged. Purge it again.`, {
            relatedFactIds: remaining.map((fact) => fact.id),
          });
        }
        await runStatement(client, STATEMENTS.purgeEntity, values);
        return null;
      }
      await runStatement(client, STATEMENTS.purgeFact, values);
      await runStatement(client, STATEMENTS.removeVector, { id: targetId });
      return null;
    }
    case 'record_proposal': {
      const { proposal } = change;
      if (await found(client, STATEMENTS.isProposalIdUsed, { id: proposal.id })) {
        refuse('already_exists', `The identifier ${proposal.id} is already used by a proposal.`);
      }
      if (!(await factExists(proposal.storedFactId)))
        refuse('not_found', `The fact ${proposal.storedFactId} does not exist.`);
      if (!(await sourceExists(proposal.sourceId))) {
        refuse('not_found', `The source ${proposal.sourceId} of proposal ${proposal.id} does not exist.`);
      }
      if (proposal.state !== 'pending' || proposal.decidedAt !== null) {
        refuse('invalid_input', `The proposal ${proposal.id} is recorded pending, with no decision.`);
      }
      await runStatement(client, STATEMENTS.insertProposal, {
        id: proposal.id,
        namespace,
        storedFactId: proposal.storedFactId,
        kind: proposal.supersession.kind,
        changedAt: proposal.supersession.kind === 'succession' ? proposal.supersession.changedAt : null,
        newFact: proposal.newFact === null ? null : JSON.stringify(proposal.newFact),
        sourceId: proposal.sourceId,
        reasonCode: proposal.reasonCode,
        proposedAt: proposal.proposedAt,
      });
      return { storedFactId: proposal.storedFactId };
    }
    case 'record_annotation': {
      const { annotation } = change;
      if (await found(client, STATEMENTS.isAnnotationIdUsed, { id: annotation.id })) {
        refuse('already_exists', `The identifier ${annotation.id} is already used by an annotation.`);
      }
      if (!(await factExists(annotation.factId)))
        refuse('not_found', `The fact ${annotation.factId} does not exist.`);
      if (!(await sourceExists(annotation.sourceId))) {
        refuse(
          'not_found',
          `The source ${annotation.sourceId} of annotation ${annotation.id} does not exist.`,
        );
      }
      await runStatement(client, STATEMENTS.insertAnnotation, { ...annotation, namespace });
      return { annotationId: annotation.id };
    }
    case 'record_merge_proposal': {
      const { proposal } = change;
      if (await found(client, STATEMENTS.isMergeProposalIdUsed, { id: proposal.id })) {
        refuse('already_exists', `The identifier ${proposal.id} is already used by a merge proposal.`);
      }
      for (const entityId of [proposal.fromEntityId, proposal.intoEntityId]) {
        if (!(await entityExists(entityId))) refuse('not_found', `The entity ${entityId} does not exist.`);
      }
      if (proposal.state !== 'pending' || proposal.decidedAt !== null) {
        refuse('invalid_input', `The merge proposal ${proposal.id} is recorded pending, with no decision.`);
      }
      // ADR 0037: a pair is proposed once, either way round, checked inside the transaction.
      if (
        await found(client, STATEMENTS.isPairProposed, {
          namespace,
          first: proposal.fromEntityId,
          second: proposal.intoEntityId,
        })
      ) {
        refuse(
          'already_exists',
          `The entities ${proposal.fromEntityId} and ${proposal.intoEntityId} were already proposed for a merge.`,
        );
      }
      await runStatement(client, STATEMENTS.insertMergeProposal, { ...proposal, namespace });
      return { fromEntityId: proposal.fromEntityId, intoEntityId: proposal.intoEntityId };
    }
    case 'decide_merge_proposal': {
      const [known] = await queryRows<{ state: string; proposed_at: string }>(
        client,
        STATEMENTS.mergeProposalState,
        {
          id: change.proposalId,
          namespace,
        },
      );
      if (known === undefined)
        refuse('not_found', `No merge proposal ${change.proposalId} in this namespace.`);
      if (known.state !== 'pending') {
        refuse('already_exists', `The merge proposal ${change.proposalId} was already ${known.state}.`);
      }
      if (changeSet.occurredAt < known.proposed_at) {
        refuse(
          'invalid_input',
          `The merge proposal ${change.proposalId} cannot be decided before it was proposed.`,
        );
      }
      await runStatement(client, STATEMENTS.decideMergeProposal, {
        id: change.proposalId,
        namespace,
        state: change.decision,
        decidedAt: changeSet.occurredAt,
      });
      return null;
    }
    case 'decide_proposal': {
      const [known] = await queryRows<{ state: string; proposed_at: string }>(
        client,
        STATEMENTS.proposalState,
        {
          id: change.proposalId,
          namespace,
        },
      );
      if (known === undefined) refuse('not_found', `No proposal ${change.proposalId} in this namespace.`);
      if (known.state !== 'pending')
        refuse('already_exists', `The proposal ${change.proposalId} was already ${known.state}.`);
      if (changeSet.occurredAt < known.proposed_at) {
        refuse(
          'invalid_input',
          `The proposal ${change.proposalId} cannot be decided before it was proposed.`,
        );
      }
      await runStatement(client, STATEMENTS.decideProposal, {
        id: change.proposalId,
        namespace,
        state: change.decision,
        decidedAt: changeSet.occurredAt,
      });
      return null;
    }
    default: {
      const unhandled: never = change;
      return unhandled;
    }
  }
}
