import {
  type Annotation,
  canReadSource,
  createNameFinder,
  type NameMentions,
  textsOfProposal,
  err,
  type FactWithSources,
  type MemoryStore,
  normaliseEntityName,
  ok,
  type ReadAccess,
  type Result,
  type Source,
  TimestampSchema,
} from '@kronomind/core';
import { splitKeywordTerms } from './build-keyword-query.ts';
import { invalidLimit } from './invalid-limit.ts';
import type { EmbeddingModel } from './embedding-model.ts';
import type { ListFactsShape } from './create-reads.ts';
import {
  ACCESS_PREDICATE,
  ARCHIVE_FILTER,
  CONFIDENCE_AT_KNOWN_AT,
  LATEST_CONFIDENCE,
  NOT_ARCHIVED,
  resolveEntityIdsOfArray,
  sameEntityIds,
  sameEntityIdsOfArray,
} from './postgres-sql-fragments.ts';
import {
  type PostgresQueryable,
  type PostgresStatement,
  postgresStatement,
  queryRows,
  toVectorText,
} from './postgres-statement.ts';
import {
  type AnnotationRow,
  type AuditRow,
  type EntityMergeProposalRow,
  type EntityMergeRow,
  type EntityRow,
  type FactRow,
  type FactVerificationRow,
  type FeedbackRow,
  type ProposedChangeRow,
  type SourceRow,
  toAnnotation,
  toAuditEntry,
  toEntity,
  toEntityMerge,
  toEntityMergeProposal,
  toFact,
  toFactVerification,
  toFeedback,
  toProposedChange,
  toSource,
} from './row-mappers.ts';
import { TIME_PREDICATE } from './time-predicate.ts';

/** The columns of a fact row, with the confidence that the read's time asks for. */
function factColumns(confidence: string): string {
  return `f.id, f.namespace, f.subject_entity_id, f.predicate, f.object_entity_id, f.object_value,
  f.object_unit, f.statement, ${confidence} AS confidence, f.valid_from, f.valid_to, f.created_at, f.invalidated_at,
  f.superseded_by_fact_id, f.purged_at`;
}

const FACT_COLUMNS_AT_KNOWN_AT = factColumns(CONFIDENCE_AT_KNOWN_AT);
const FACT_COLUMNS_LATEST = factColumns(LATEST_CONFIDENCE);

const SOURCE_COLUMNS =
  'id, namespace, kind, locator, version, content, content_hash, observed_at, created_at, purged_at, access_label';

/**
 * The SQL of `listFacts` for one combination of filters, as the SQLite store builds it. Every
 * value is a bound parameter. Ties are ordered by `seq`, which orders rows as SQLite's rowid does.
 */
function buildPostgresListFactsSql(shape: ListFactsShape): string {
  const conditions = ['f.namespace = @namespace'];
  if (shape.hasSubject) conditions.push(`f.subject_entity_id IN (${sameEntityIds('@subjectEntityId')})`);
  if (shape.hasPredicate) conditions.push('f.predicate = @predicate');
  if (shape.hasSupersededBy) conditions.push('f.superseded_by_fact_id = @supersededByFactId');
  if (shape.time === 'live') conditions.push('f.invalidated_at IS NULL');
  if (shape.time === 'filter') conditions.push(TIME_PREDICATE);
  if (shape.excludeArchived) conditions.push(NOT_ARCHIVED);
  conditions.push(ACCESS_PREDICATE);
  const where = conditions.join('\n  AND ');
  const columns = shape.time === 'filter' ? FACT_COLUMNS_AT_KNOWN_AT : FACT_COLUMNS_LATEST;
  const select = (extra: string): string =>
    `SELECT ${columns}, f.seq AS row_order FROM fact f WHERE ${where}${extra}`;
  if (!shape.hasTouching) return `${select('')} ORDER BY f.created_at DESC, f.seq DESC LIMIT @limit`;
  const touching = (column: string): string =>
    select(`\n  AND f.${column} IN (${sameEntityIdsOfArray('@touchingEntityIds')})`);
  return `SELECT * FROM (${touching('subject_entity_id')} UNION ${touching('object_entity_id')}) AS touching
    ORDER BY created_at DESC, row_order DESC LIMIT @limit`;
}

/** The name of the `listFacts` statement of one combination of filters. */
function listFactsStatementName(shape: ListFactsShape): string {
  const flags = [
    shape.hasSubject,
    shape.hasPredicate,
    shape.hasTouching,
    shape.hasSupersededBy,
    shape.excludeArchived,
  ]
    .map((flag) => (flag ? '1' : '0'))
    .join('');
  return `list_facts_${flags}_${shape.time}`;
}

/** The value bound to `@access`: null with no caller, else the caller's labels. */
function toAccessArray(access: ReadAccess): readonly string[] | null {
  return access === null ? null : access;
}

/** How many rows one page of the search of names reads. */
const NAME_SEARCH_PAGE_SIZE = 1_000;

const STATEMENTS = {
  entitiesByName: postgresStatement(
    'entities_by_name',
    'SELECT id, namespace, type, name, created_at FROM entity WHERE namespace = @namespace AND name_key = @nameKey AND purged_at IS NULL ORDER BY seq',
  ),
  entitiesByNameAndType: postgresStatement(
    'entities_by_name_and_type',
    `SELECT id, namespace, type, name, created_at FROM entity
     WHERE namespace = @namespace AND name_key = @nameKey AND type = @type AND purged_at IS NULL`,
  ),
  entitiesByIds: postgresStatement(
    'entities_by_ids',
    `SELECT id, namespace, type, name, created_at FROM entity WHERE namespace = @namespace AND id = ANY (@ids::text[])`,
  ),
  visibleFact: postgresStatement(
    'visible_fact',
    `SELECT ${FACT_COLUMNS_LATEST} FROM fact f WHERE f.id = @id AND f.namespace = @namespace AND ${ACCESS_PREDICATE}`,
  ),
  source: postgresStatement(
    'source_by_id',
    `SELECT ${SOURCE_COLUMNS} FROM source WHERE id = @id AND namespace = @namespace`,
  ),
  sourcesOfFacts: postgresStatement(
    'sources_of_facts',
    `SELECT fs.fact_id, s.id, s.namespace, s.kind, s.locator, s.version, s.content, s.content_hash,
            s.observed_at, s.created_at, s.purged_at, s.access_label
     FROM fact_source fs JOIN source s ON s.id = fs.source_id
     WHERE s.namespace = @namespace AND fs.fact_id = ANY (@factIds::text[])
     ORDER BY s.created_at, s.seq`,
  ),
  annotationsOfFacts: postgresStatement(
    'annotations_of_facts',
    `SELECT a.id AS annotation_id, a.namespace AS annotation_namespace, a.fact_id, a.kind, a.source_id,
            a.created_at AS annotation_created_at,
            s.id, s.namespace, s.kind AS source_kind, s.locator, s.version, s.content, s.content_hash,
            s.observed_at, s.created_at, s.purged_at, s.access_label
     FROM annotation a JOIN source s ON s.id = a.source_id
     WHERE a.namespace = @namespace AND a.fact_id = ANY (@factIds::text[])
     ORDER BY a.created_at, a.seq`,
  ),
  auditEntries: postgresStatement(
    'audit_entries',
    `SELECT a.id, a.namespace, a.operation_id, a.operation, a.action, a.target_kind, a.target_id, a.trigger,
            c.caller_id, a.reason_code, a.source_id, a.detail, a.occurred_at
     FROM audit_log a
     LEFT JOIN change_set_caller c ON c.operation_id = a.operation_id AND c.namespace = a.namespace
     WHERE a.namespace = @namespace AND a.target_kind = @targetKind AND a.target_id = @targetId ORDER BY a.id`,
  ),
  // The keyword lane (ADR 0039, 7): one phrase per term, joined with OR, empty phrases left out;
  // the best match first by ts_rank (ADR 0041). The time predicate is in the same query, before the limit.
  byKeyword: postgresStatement(
    'facts_by_keyword',
    `WITH q AS (
       SELECT string_agg(phraseto_tsquery('simple', term)::text, ' | ')::tsquery AS query
       FROM unnest(@terms::text[]) AS term
       WHERE numnode(phraseto_tsquery('simple', term)) > 0)
     , chosen AS MATERIALIZED (
       SELECT f.id, f.seq, ts_rank(f.statement_tsv, q.query) AS rank
       FROM fact f, q
       WHERE f.statement_tsv @@ q.query AND f.namespace = @namespace AND ${TIME_PREDICATE} AND ${ARCHIVE_FILTER}
         AND ${ACCESS_PREDICATE}
       ORDER BY rank DESC, f.seq DESC LIMIT @limit)
     SELECT ${FACT_COLUMNS_AT_KNOWN_AT}
     FROM chosen JOIN fact f ON f.id = chosen.id
     ORDER BY chosen.rank DESC, chosen.seq DESC`,
  ),
  // The vector lane: an exact scan, nearest first, with the filters in the same query. It chooses
  // its facts before reading their columns (ADR 0041), which keeps the same facts in the same order.
  byVector: postgresStatement(
    'facts_by_vector',
    `WITH chosen AS MATERIALIZED (
       SELECT f.id, f.seq, e.embedding <=> @vector::vector AS distance
       FROM fact f JOIN fact_embedding e ON e.fact_id = f.id
       WHERE f.namespace = @namespace AND ${TIME_PREDICATE} AND ${ARCHIVE_FILTER} AND ${ACCESS_PREDICATE}
       ORDER BY distance, f.seq LIMIT @limit)
     SELECT ${FACT_COLUMNS_AT_KNOWN_AT}
     FROM chosen JOIN fact f ON f.id = chosen.id
     ORDER BY chosen.distance, chosen.seq`,
  ),
  factsOfSources: postgresStatement(
    'facts_of_sources',
    `SELECT ${FACT_COLUMNS_LATEST} FROM fact f
     WHERE f.namespace = @namespace AND f.id IN (
       SELECT fs.fact_id FROM fact_source fs WHERE fs.source_id = ANY (@sourceIds::text[]))
     ORDER BY f.created_at, f.seq`,
  ),
  // For the search of names, which runs in this process so that both stores decide alike (ADR 0049).
  // Paged, so that a large memory's texts are never all held at once.
  unpurgedEntities: postgresStatement(
    'unpurged_entities',
    `SELECT id, namespace, type, name, created_at, seq AS row_order FROM entity
     WHERE namespace = @namespace AND purged_at IS NULL AND seq > @after ORDER BY seq LIMIT @limit`,
  ),
  unpurgedFacts: postgresStatement(
    'unpurged_facts',
    `SELECT ${FACT_COLUMNS_LATEST}, f.seq AS row_order FROM fact f
     WHERE f.namespace = @namespace AND f.purged_at IS NULL AND f.seq > @after ORDER BY f.seq LIMIT @limit`,
  ),
  unpurgedSources: postgresStatement(
    'unpurged_sources',
    `SELECT ${SOURCE_COLUMNS}, seq AS row_order FROM source
     WHERE namespace = @namespace AND purged_at IS NULL AND seq > @after ORDER BY seq LIMIT @limit`,
  ),
  proposals: postgresStatement(
    'proposals',
    `SELECT id, namespace, stored_fact_id, kind, changed_at, new_fact, source_id, reason_code,
            proposed_at, state, decided_at, seq AS row_order
     FROM proposed_change WHERE namespace = @namespace AND seq > @after ORDER BY seq LIMIT @limit`,
  ),
  sourcesByHash: postgresStatement(
    'sources_by_hash',
    `SELECT ${SOURCE_COLUMNS} FROM source WHERE namespace = @namespace AND content_hash = @contentHash
     ORDER BY created_at, seq`,
  ),
  mergesFrom: postgresStatement('merges_from', resolveEntityIdsOfArray('@ids')),
  pendingProposals: postgresStatement(
    'pending_proposals',
    `SELECT id, namespace, stored_fact_id, kind, changed_at, new_fact, source_id, reason_code,
            proposed_at, state, decided_at
     FROM proposed_change WHERE namespace = @namespace AND state = 'pending' ORDER BY proposed_at, seq`,
  ),
  proposalsOfFact: postgresStatement(
    'proposals_of_fact',
    `SELECT id, namespace, stored_fact_id, kind, changed_at, new_fact, source_id, reason_code,
            proposed_at, state, decided_at
     FROM proposed_change WHERE namespace = @namespace AND stored_fact_id = @factId
     ORDER BY proposed_at, seq`,
  ),
  mergeProposals: postgresStatement(
    'merge_proposals',
    `SELECT id, namespace, from_entity_id, into_entity_id, reason_code, proposed_at, state, decided_at
     FROM proposed_entity_merge WHERE namespace = @namespace ORDER BY proposed_at, seq`,
  ),
  merges: postgresStatement(
    'merges',
    `SELECT id, namespace, from_entity_id, into_entity_id, merged_at, undone_at FROM entity_merge
     WHERE namespace = @namespace ORDER BY merged_at, seq`,
  ),
  feedback: postgresStatement(
    'feedback_of_fact',
    `SELECT id, namespace, fact_id, signal, trigger, source_id, recorded_at FROM feedback
     WHERE namespace = @namespace AND fact_id = @factId ORDER BY recorded_at, seq`,
  ),
  // Paged by identifier, in byte order as SQLite compares text.
  entityPage: postgresStatement(
    'entity_page',
    `SELECT id, namespace, type, name, created_at FROM entity
     WHERE namespace = @namespace AND purged_at IS NULL AND (@after::text IS NULL OR id COLLATE "C" > @after::text)
     ORDER BY id COLLATE "C" LIMIT @limit`,
  ),
  unusedFacts: postgresStatement(
    'unused_facts',
    `SELECT ${FACT_COLUMNS_LATEST} FROM fact f
     WHERE f.namespace = @namespace AND ${TIME_PREDICATE} AND f.created_at < @unusedSince AND ${NOT_ARCHIVED}
       AND NOT EXISTS (SELECT 1 FROM fact_usage u WHERE u.fact_id = f.id AND u.last_recalled_at >= @unusedSince)
       AND EXISTS (SELECT 1 FROM fact_usage_tracking t WHERE t.namespace = @namespace AND t.started_at <= @unusedSince)
     ORDER BY f.created_at, f.seq LIMIT @limit`,
  ),
  verifications: postgresStatement(
    'verifications_of_fact',
    `SELECT id, namespace, fact_id, outcome, method, verified_at FROM fact_verification
     WHERE namespace = @namespace AND fact_id = @factId ORDER BY seq`,
  ),
  staleFacts: postgresStatement(
    'stale_facts',
    `SELECT * FROM (
       SELECT ${FACT_COLUMNS_LATEST}, f.seq AS row_order,
         COALESCE((SELECT max(v.verified_at) FROM fact_verification v WHERE v.fact_id = f.id), f.created_at)
           AS last_verified_at
       FROM fact f
       WHERE f.namespace = @namespace AND ${TIME_PREDICATE}) AS stale
     WHERE last_verified_at < @notVerifiedSince::timestamptz
        OR (@confidenceBelow::double precision IS NOT NULL AND confidence < @confidenceBelow::double precision)
     ORDER BY last_verified_at, row_order LIMIT @limit`,
  ),
  orphanedFacts: postgresStatement(
    'orphaned_facts',
    `SELECT ${FACT_COLUMNS_LATEST} FROM fact f
     WHERE f.namespace = @namespace AND f.invalidated_at IS NULL
       AND (NOT EXISTS (
              SELECT 1 FROM fact_source fs JOIN source s ON s.id = fs.source_id
              WHERE fs.fact_id = f.id AND s.purged_at IS NULL)
            OR (SELECT v.outcome FROM fact_verification v WHERE v.fact_id = f.id
                ORDER BY v.verified_at DESC, v.seq DESC LIMIT 1) = 'source_missing')
     ORDER BY f.seq LIMIT @limit`,
  ),
  openArchives: postgresStatement(
    'open_archives',
    `SELECT fact_id, archived_at FROM fact_archive
     WHERE namespace = @namespace AND unarchived_at IS NULL AND fact_id = ANY (@factIds::text[])`,
  ),
} as const;

type SourceOfFactRow = SourceRow & { readonly fact_id: string };
type AnnotationWithSourceRow = AnnotationRow & Omit<SourceRow, 'kind'> & { readonly source_kind: string };

/**
 * Builds the reads of a Postgres store, which answer as the SQLite store's do. They throw what the
 * driver throws and `UnreadableRow`; the caller turns both into `storage_failed`.
 */
export function createPostgresReads(db: PostgresQueryable, embeddingModel: EmbeddingModel) {
  const listStatements = new Map<string, PostgresStatement>();

  // Five queries for any number of facts: their merges, entities, sources, annotations and archivings.
  const withSources = async (
    rows: readonly FactRow[],
    namespace: string,
    access: ReadAccess,
  ): Promise<FactWithSources[]> => {
    if (rows.length === 0) return [];
    const recorded = new Set<string>();
    for (const row of rows) {
      recorded.add(row.subject_entity_id);
      if (row.object_entity_id !== null) recorded.add(row.object_entity_id);
    }
    const factIds = rows.map((fact) => fact.id);
    const merged = await queryRows<{ from_entity_id: string; into_entity_id: string }>(
      db,
      STATEMENTS.mergesFrom,
      {
        namespace,
        ids: [...recorded],
      },
    );
    const resolvedTo = new Map(merged.map((row) => [row.from_entity_id, row.into_entity_id]));
    const resolve = (entityId: string): string => resolvedTo.get(entityId) ?? entityId;
    const entityRows = await queryRows<EntityRow>(db, STATEMENTS.entitiesByIds, {
      namespace,
      ids: [...new Set([...recorded].map(resolve))],
    });
    const entities = new Map(entityRows.map((row) => [row.id, toEntity(row)]));
    const sourcesOf = new Map<string, Source[]>();
    for (const row of await queryRows<SourceOfFactRow>(db, STATEMENTS.sourcesOfFacts, {
      namespace,
      factIds,
    })) {
      const source = toSource(row);
      if (!canReadSource(source, access)) continue;
      const sources = sourcesOf.get(row.fact_id) ?? [];
      sources.push(source);
      sourcesOf.set(row.fact_id, sources);
    }
    const annotationsOf = new Map<string, { annotation: Annotation; source: Source }[]>();
    for (const row of await queryRows<AnnotationWithSourceRow>(db, STATEMENTS.annotationsOfFacts, {
      namespace,
      factIds,
    })) {
      const linked = annotationsOf.get(row.fact_id) ?? [];
      linked.push({ annotation: toAnnotation(row), source: toSource({ ...row, kind: row.source_kind }) });
      annotationsOf.set(row.fact_id, linked);
    }
    const archives = await queryRows<{ fact_id: string; archived_at: string }>(db, STATEMENTS.openArchives, {
      namespace,
      factIds,
    });
    const archivedAt = new Map(archives.map((row) => [row.fact_id, TimestampSchema.parse(row.archived_at)]));
    return rows.flatMap((row) => {
      const subject = entities.get(resolve(row.subject_entity_id));
      if (subject === undefined) return [];
      const objectEntity =
        row.object_entity_id === null ? null : (entities.get(resolve(row.object_entity_id)) ?? null);
      return [
        {
          fact: toFact(row),
          subject,
          objectEntity,
          sources: sourcesOf.get(row.id) ?? [],
          annotations: annotationsOf.get(row.id) ?? [],
          archivedAt: archivedAt.get(row.id) ?? null,
        },
      ];
    });
  };

  const visibleFact = async (id: string, namespace: string, access: ReadAccess) => {
    const [row] = await queryRows<FactRow>(db, STATEMENTS.visibleFact, {
      id,
      namespace,
      access: toAccessArray(access),
    });
    return row === undefined ? null : ((await withSources([row], namespace, access))[0] ?? null);
  };

  return {
    async findEntities(query: Parameters<MemoryStore['findEntities']>[0]) {
      const nameKey = normaliseEntityName(query.name);
      const rows =
        query.type === null
          ? await queryRows<EntityRow>(db, STATEMENTS.entitiesByName, { namespace: query.namespace, nameKey })
          : await queryRows<EntityRow>(db, STATEMENTS.entitiesByNameAndType, {
              namespace: query.namespace,
              nameKey,
              type: query.type,
            });
      return ok(rows.map(toEntity));
    },

    async getFact(query: Parameters<MemoryStore['getFact']>[0]) {
      return ok(await visibleFact(query.factId, query.namespace, query.access));
    },

    async listFacts(
      query: Parameters<MemoryStore['listFacts']>[0],
    ): Promise<Result<readonly FactWithSources[]>> {
      if (!Number.isInteger(query.limit) || query.limit < 1) return invalidLimit();
      const shape: ListFactsShape = {
        hasSubject: query.subjectEntityId !== null,
        hasPredicate: query.predicate !== null,
        hasTouching: query.touchingEntityIds !== null,
        hasSupersededBy: query.supersededByFactId !== null,
        time: typeof query.time === 'string' ? query.time : 'filter',
        excludeArchived: query.excludeArchived === true,
      };
      const name = listFactsStatementName(shape);
      let statement = listStatements.get(name);
      if (statement === undefined) {
        statement = postgresStatement(name, buildPostgresListFactsSql(shape));
        listStatements.set(name, statement);
      }
      const parameters: Record<string, unknown> = {
        namespace: query.namespace,
        limit: query.limit,
        access: toAccessArray(query.access),
      };
      if (query.subjectEntityId !== null) parameters.subjectEntityId = query.subjectEntityId;
      if (query.predicate !== null) parameters.predicate = query.predicate;
      if (query.supersededByFactId !== null) parameters.supersededByFactId = query.supersededByFactId;
      if (query.touchingEntityIds !== null) parameters.touchingEntityIds = query.touchingEntityIds;
      if (typeof query.time !== 'string') {
        parameters.validAt = query.time.validAt;
        parameters.knownAt = query.time.knownAt;
      }
      const rows = await queryRows<FactRow>(db, statement, parameters);
      return ok(await withSources(rows, query.namespace, query.access));
    },

    async searchFactsByVector(
      query: Parameters<MemoryStore['searchFactsByVector']>[0],
    ): Promise<Result<readonly FactWithSources[]>> {
      if (!Number.isInteger(query.limit) || query.limit < 1) return invalidLimit();
      if (query.vector.length !== embeddingModel.dimensions) {
        return err(
          'invalid_input',
          `The query vector has ${query.vector.length} dimensions, but this memory holds vectors of ${embeddingModel.dimensions}.`,
        );
      }
      const rows = await queryRows<FactRow>(db, STATEMENTS.byVector, {
        vector: toVectorText(query.vector),
        namespace: query.namespace,
        validAt: query.time.validAt,
        knownAt: query.time.knownAt,
        limit: query.limit,
        excludeArchived: query.excludeArchived === true,
        access: toAccessArray(query.access),
      });
      return ok(await withSources(rows, query.namespace, query.access));
    },

    async searchFactsByKeyword(
      query: Parameters<MemoryStore['searchFactsByKeyword']>[0],
    ): Promise<Result<readonly FactWithSources[]>> {
      if (!Number.isInteger(query.limit) || query.limit < 1) return invalidLimit();
      const terms = splitKeywordTerms(query.text);
      if (terms.length === 0) return ok([]);
      const rows = await queryRows<FactRow>(db, STATEMENTS.byKeyword, {
        terms,
        namespace: query.namespace,
        validAt: query.time.validAt,
        knownAt: query.time.knownAt,
        limit: query.limit,
        excludeArchived: query.excludeArchived === true,
        access: toAccessArray(query.access),
      });
      return ok(await withSources(rows, query.namespace, query.access));
    },

    async findNameMentions(
      query: Parameters<MemoryStore['findNameMentions']>[0],
    ): Promise<Result<NameMentions>> {
      const { namespace } = query;
      const holdsName = createNameFinder(query.names);
      const keepNamed = async <Row>(
        statement: PostgresStatement,
        textsOf: (row: Row) => readonly (string | null)[],
      ): Promise<Row[]> => {
        const kept: Row[] = [];
        let after = 0;
        for (;;) {
          const page = await queryRows<Row & { readonly row_order: string | number }>(db, statement, {
            namespace,
            after,
            limit: NAME_SEARCH_PAGE_SIZE,
          });
          kept.push(...page.filter((row) => textsOf(row).some((text) => text !== null && holdsName(text))));
          const last = page.at(-1);
          if (last === undefined || page.length < NAME_SEARCH_PAGE_SIZE) return kept;
          after = Number(last.row_order);
        }
      };
      const entities = await keepNamed<EntityRow>(STATEMENTS.unpurgedEntities, (row) => [row.name]);
      const facts = await keepNamed<FactRow>(STATEMENTS.unpurgedFacts, (row) => [
        row.statement,
        row.object_value,
      ]);
      const sources = await keepNamed<SourceRow>(STATEMENTS.unpurgedSources, (row) => [
        row.content,
        row.locator,
      ]);
      const proposals = await keepNamed<ProposedChangeRow>(STATEMENTS.proposals, (row) =>
        textsOfProposal(toProposedChange(row)),
      );
      return ok({
        entities: entities.map(toEntity),
        facts: await withSources(facts, namespace, null),
        sources: sources.map(toSource),
        proposals: proposals.map(toProposedChange),
      });
    },

    async getSource(query: Parameters<MemoryStore['getSource']>[0]) {
      const [row] = await queryRows<SourceRow>(db, STATEMENTS.source, {
        id: query.sourceId,
        namespace: query.namespace,
      });
      return ok(row === undefined ? null : toSource(row));
    },

    async listAuditEntries(query: Parameters<MemoryStore['listAuditEntries']>[0]) {
      const rows = await queryRows<AuditRow>(db, STATEMENTS.auditEntries, { ...query });
      return ok(rows.map(toAuditEntry));
    },

    async listFactsOfSources(query: Parameters<MemoryStore['listFactsOfSources']>[0]) {
      const rows = await queryRows<FactRow>(db, STATEMENTS.factsOfSources, {
        namespace: query.namespace,
        sourceIds: query.sourceIds,
      });
      return ok(await withSources(rows, query.namespace, null));
    },

    async findSourcesByContentHash(query: Parameters<MemoryStore['findSourcesByContentHash']>[0]) {
      const rows = await queryRows<SourceRow>(db, STATEMENTS.sourcesByHash, { ...query });
      return ok(rows.map(toSource));
    },

    async listPendingProposals(query: Parameters<MemoryStore['listPendingProposals']>[0]) {
      const listed = [];
      for (const row of await queryRows<ProposedChangeRow>(db, STATEMENTS.pendingProposals, {
        namespace: query.namespace,
      })) {
        const proposal = toProposedChange(row);
        // The proposal's own source holds the new statement, so it must be readable too (FL-108).
        const [ownSource] = await queryRows<SourceRow>(db, STATEMENTS.source, {
          id: proposal.sourceId,
          namespace: query.namespace,
        });
        if (ownSource === undefined || !canReadSource(toSource(ownSource), query.access)) continue;
        const storedFact = await visibleFact(proposal.storedFactId, query.namespace, query.access);
        if (storedFact !== null) listed.push({ proposal, storedFact });
      }
      return ok(listed);
    },

    async listProposalsOfFact(query: Parameters<MemoryStore['listProposalsOfFact']>[0]) {
      const rows = await queryRows<ProposedChangeRow>(db, STATEMENTS.proposalsOfFact, { ...query });
      return ok(rows.map(toProposedChange));
    },

    async listEntityMerges(query: Parameters<MemoryStore['listEntityMerges']>[0]) {
      return ok((await queryRows<EntityMergeRow>(db, STATEMENTS.merges, { ...query })).map(toEntityMerge));
    },

    async listEntityMergeProposals(query: Parameters<MemoryStore['listEntityMergeProposals']>[0]) {
      const rows = await queryRows<EntityMergeProposalRow>(db, STATEMENTS.mergeProposals, { ...query });
      return ok(rows.map(toEntityMergeProposal));
    },

    async listFeedback(query: Parameters<MemoryStore['listFeedback']>[0]) {
      return ok((await queryRows<FeedbackRow>(db, STATEMENTS.feedback, { ...query })).map(toFeedback));
    },

    async listEntities(query: Parameters<MemoryStore['listEntities']>[0]) {
      if (!Number.isInteger(query.limit) || query.limit < 1) return invalidLimit();
      const rows = await queryRows<EntityRow>(db, STATEMENTS.entityPage, {
        namespace: query.namespace,
        after: query.afterEntityId,
        limit: query.limit,
      });
      return ok(rows.map(toEntity));
    },

    async listUnusedFacts(query: Parameters<MemoryStore['listUnusedFacts']>[0]) {
      if (!Number.isInteger(query.limit) || query.limit < 1) return invalidLimit();
      const rows = await queryRows<FactRow>(db, STATEMENTS.unusedFacts, {
        namespace: query.namespace,
        validAt: query.currentAt,
        knownAt: query.currentAt,
        unusedSince: query.unusedSince,
        limit: query.limit,
      });
      return ok(await withSources(rows, query.namespace, null));
    },

    async listVerifications(query: Parameters<MemoryStore['listVerifications']>[0]) {
      const rows = await queryRows<FactVerificationRow>(db, STATEMENTS.verifications, { ...query });
      return ok(rows.map(toFactVerification));
    },

    async listStaleFacts(query: Parameters<MemoryStore['listStaleFacts']>[0]) {
      if (!Number.isInteger(query.limit) || query.limit < 1) return invalidLimit();
      const rows = await queryRows<FactRow>(db, STATEMENTS.staleFacts, {
        namespace: query.namespace,
        validAt: query.currentAt,
        knownAt: query.currentAt,
        notVerifiedSince: query.notVerifiedSince,
        confidenceBelow: query.confidenceBelow,
        limit: query.limit,
      });
      return ok(await withSources(rows, query.namespace, null));
    },

    async listOrphanedFacts(query: Parameters<MemoryStore['listOrphanedFacts']>[0]) {
      if (!Number.isInteger(query.limit) || query.limit < 1) return invalidLimit();
      const rows = await queryRows<FactRow>(db, STATEMENTS.orphanedFacts, {
        namespace: query.namespace,
        limit: query.limit,
      });
      return ok(await withSources(rows, query.namespace, null));
    },
  };
}
