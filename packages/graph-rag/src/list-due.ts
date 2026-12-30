import {
  type CalendarDay,
  err,
  isCalendarDate,
  listUnfinishedEntities,
  type Namespace,
  type OperationDeps,
  ok,
  type Result,
  type UnfinishedEntity,
} from '@kronomind/core';

export type ListDueDeps = Pick<OperationDeps, 'store' | 'domain' | 'now'> & {
  /** The time zone that decides which day it is. Left out, UTC. */
  readonly timeZone?: string;
  /**
   * Only for a server with no caller: a due list read for a caller would need the access filter and
   * a read record of its own (ADR 0051).
   */
  readonly caller: null;
};

/** Something unfinished whose day is known. */
export type DueEntity = UnfinishedEntity & { readonly dueOn: CalendarDay };

export type DueListResult = {
  /** The day it is for the owner. */
  readonly today: CalendarDay;
  /** The last day the answer covers. */
  readonly until: CalendarDay;
  /** Everything due up to that day, what is late included, soonest first. */
  readonly due: readonly DueEntity[];
  /** Everything unfinished with no day, so that it is not forgotten. */
  readonly undated: readonly UnfinishedEntity[];
};

/**
 * FL-159, ADR 0051. Lists what is unfinished and due up to a day, today when none is given, and
 * apart from it what has no day. Every such thing is returned, however many there are: `recall`
 * ranks and leaves some out. Makes no LLM call and changes nothing. Answers `invalid_input` for a
 * day that does not exist and under a domain that declares no due list.
 */
export async function listDue(
  deps: ListDueDeps,
  input: { readonly namespace: Namespace; readonly until: CalendarDay | null },
): Promise<Result<DueListResult>> {
  if (input.until !== null && !isCalendarDate(input.until)) {
    return err(
      'invalid_input',
      `"${input.until}" is not a day. Give a day that exists, written as 2026-03-15.`,
    );
  }
  const listed = await listUnfinishedEntities(deps, { namespace: input.namespace });
  if (!listed.ok) return listed;
  const { today, entities } = listed.value;
  const until = input.until ?? today;
  return ok({
    today,
    until,
    due: entities.flatMap((found) =>
      found.dueOn === null || found.dueOn > until ? [] : [{ ...found, dueOn: found.dueOn }],
    ),
    undated: entities.filter((found) => found.dueOn === null),
  });
}
