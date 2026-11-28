import type { ReadAccess } from '@kronomind/core';

/**
 * The access predicate of ADR 0031, for a fact row aliased `f`: with no caller, `@access` is
 * null and every fact passes; otherwise a fact passes when at least one of its sources has no
 * access label or one of the access labels in `@access`, a JSON array. It sits in the same query as the time
 * predicate, so a lane's limit counts only facts the caller may read. This is the only place
 * the condition is written; `canReadFact` in core is the same rule for the in-memory store.
 */
export const ACCESS_PREDICATE = `(@access IS NULL OR EXISTS (
    SELECT 1 FROM fact_source fs JOIN source s ON s.id = fs.source_id
    WHERE fs.fact_id = f.id
      AND (s.access_label IS NULL OR s.access_label IN (SELECT value FROM json_each(@access)))))`;

/** The value bound to `@access`: null with no caller, else the caller's labels as a JSON array. */
export function toAccessParameter(access: ReadAccess): string | null {
  return access === null ? null : JSON.stringify(access);
}
