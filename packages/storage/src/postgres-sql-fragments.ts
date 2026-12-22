// The SQL fragments of the Postgres store: the same rules as entity-resolution-sql.ts,
// confidence-columns.ts and access-predicate.ts in SQLite, in Postgres's dialect. A list of
// identifiers or labels is bound as a text array, where SQLite binds a JSON array. The time
// predicate is the same text in both, in time-predicate.ts.

const IN_FORCE = 'm.namespace = @namespace AND m.undone_at IS NULL';

/** Whether an identifier, given as an SQL expression, is the end of its chain: merged into nothing. */
function isEndOfChain(id: string): string {
  return `NOT EXISTS (SELECT 1 FROM entity_merge m WHERE ${IN_FORCE} AND m.from_entity_id = ${id})`;
}

/** A SELECT of the identifiers given, and every entity they were merged into, step by step. */
function chainUp(start: string): string {
  return `chain(id) AS (${start}
    UNION SELECT m.into_entity_id FROM entity_merge m JOIN chain ON m.from_entity_id = chain.id WHERE ${IN_FORCE})`;
}

/** A SELECT of the ends of the chains, and every entity merged into them, step by step. */
const CHAIN_DOWN = `down(id) AS (SELECT c.id FROM chain c WHERE ${isEndOfChain('c.id')}
    UNION SELECT m.from_entity_id FROM entity_merge m JOIN down ON m.into_entity_id = down.id WHERE ${IN_FORCE})`;

/** A SELECT of every identifier that resolves to the same entity as the text parameter given. */
export function sameEntityIds(parameter: string): string {
  const id = `${parameter}::text`;
  return `WITH RECURSIVE ${chainUp(`SELECT ${id}`)}, ${CHAIN_DOWN} SELECT id FROM down UNION SELECT ${id}`;
}

/** A SELECT of every identifier that resolves to the same entity as any in a text array parameter. */
export function sameEntityIdsOfArray(parameter: string): string {
  const asked = `SELECT unnest(${parameter}::text[])`;
  return `WITH RECURSIVE ${chainUp(asked)}, ${CHAIN_DOWN} SELECT id FROM down UNION ${asked}`;
}

/** The entity a text parameter resolves to: the end of its chain. */
export function resolvedEntityId(parameter: string): string {
  return `(WITH RECURSIVE ${chainUp(`SELECT ${parameter}::text`)} SELECT c.id FROM chain c WHERE ${isEndOfChain('c.id')})`;
}

/** For each identifier of a text array parameter that is merged, the entity it resolves to. */
export function resolveEntityIdsOfArray(parameter: string): string {
  return `WITH RECURSIVE chain(start, id) AS (SELECT value, value FROM unnest(${parameter}::text[]) AS value
    UNION SELECT chain.start, m.into_entity_id FROM entity_merge m JOIN chain ON m.from_entity_id = chain.id WHERE ${IN_FORCE})
    SELECT c.start AS from_entity_id, c.id AS into_entity_id FROM chain c
    WHERE c.id <> c.start AND ${isEndOfChain('c.id')}`;
}

/**
 * The confidence of a fact row aliased `f`: its latest adjustment, or its confidence at recording.
 * Adjustments with the same time are ordered by `seq`, so the later insertion wins.
 */
const latestAdjustment = (condition: string): string =>
  `COALESCE((SELECT c.confidence FROM fact_confidence c
    WHERE c.fact_id = f.id${condition}
    ORDER BY c.adjusted_at DESC, c.seq DESC LIMIT 1), f.confidence)`;

/** The latest confidence recorded, for a read that has no known-at date. */
export const LATEST_CONFIDENCE = latestAdjustment('');

/** The latest confidence recorded at or before the read's `@knownAt`. */
export const CONFIDENCE_AT_KNOWN_AT = latestAdjustment(' AND c.adjusted_at <= @knownAt');

/**
 * The access predicate of ADR 0031, for a fact row aliased `f`: with no caller, `@access` is null
 * and every fact passes; otherwise a fact passes when at least one of its sources has no access
 * label or one of the labels in `@access`, a text array.
 */
export const ACCESS_PREDICATE = `(@access::text[] IS NULL OR EXISTS (
    SELECT 1 FROM fact_source fs JOIN source s ON s.id = fs.source_id
    WHERE fs.fact_id = f.id
      AND (s.access_label IS NULL OR s.access_label = ANY (@access::text[]))))`;

/** For a fact row aliased `f`: it has no archiving in force (FL-065). */
export const NOT_ARCHIVED =
  'NOT EXISTS (SELECT 1 FROM fact_archive a WHERE a.fact_id = f.id AND a.unarchived_at IS NULL)';

/** In a lane: leave out archived facts when `@excludeArchived` is true. */
export const ARCHIVE_FILTER = `(NOT @excludeArchived::boolean OR ${NOT_ARCHIVED})`;
