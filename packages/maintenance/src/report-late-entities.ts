import {
  calendarDayIn,
  listUnfinishedEntities,
  type Namespace,
  type OperationDeps,
  ok,
  type Result,
} from '@kronomind/core';
import type { JobCounts } from './run-maintenance.ts';

/**
 * The late report (FL-159, ADR 0051): flags every unfinished entity of the domain's due list whose
 * day has passed in the given time zone, by its identifier with the day it was due, for a person to
 * see. It changes nothing: that something is late does not say that it is done or dropped.
 */
export async function reportLateEntities(
  deps: Pick<OperationDeps, 'store' | 'domain' | 'now'> & { readonly timeZone: string },
  input: { readonly namespace: Namespace },
): Promise<Result<JobCounts>> {
  const at = deps.now();
  const listed = await listUnfinishedEntities(deps, { namespace: input.namespace, at });
  if (!listed.ok) return listed;
  const today = calendarDayIn(deps.timeZone, at).day;
  const flaggedItems = listed.value.flatMap(({ entity, dueOn }) =>
    dueOn !== null && dueOn < today ? [{ id: entity.id, reason: `late: due on ${dueOn}` }] : [],
  );
  return ok({
    examined: listed.value.length,
    changed: 0,
    flagged: flaggedItems.length,
    failed: 0,
    undecided: 0,
    flaggedItems,
  });
}
