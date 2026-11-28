import type { Caller } from './caller.ts';
import type { AccessLabel, Source } from './fact.ts';

/**
 * EPIC-15, ADR 0031. What a read may return: the access labels of the caller it is for, or null
 * for a read with no caller (the MCP server over stdio, maintenance, a command a person runs),
 * which has no access filter. An empty list reads open sources only.
 */
export type ReadAccess = readonly AccessLabel[] | null;

/** What a read for this caller may return: its access labels, or no filter for no caller. */
export function readAccessOf(caller: Pick<Caller, 'accessLabels'> | null): ReadAccess {
  return caller === null ? null : caller.accessLabels;
}

/**
 * Whether a reader may read a source: always with no caller, otherwise when the source has no
 * access label or one of the caller's. Every store applies exactly this, with `canReadFact`.
 */
export function canReadSource(source: Pick<Source, 'accessLabel'>, access: ReadAccess): boolean {
  return access === null || source.accessLabel === null || access.includes(source.accessLabel);
}

/** Whether a fact is visible: when at least one of its sources can be read (ADR 0031). */
export function canReadFact(sources: readonly Pick<Source, 'accessLabel'>[], access: ReadAccess): boolean {
  return access === null || sources.some((source) => canReadSource(source, access));
}
