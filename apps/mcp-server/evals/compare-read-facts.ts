// What a real model read from a text against what the text states: shared by the support texts of
// FL-152 and the notes of FL-161.
import { normaliseEntityName, parseDateInput } from '@kronomind/core';

/** A fact as `remember` recorded it. */
export type ReadFact = {
  readonly subject: { readonly type: string; readonly name: string };
  readonly predicate: string;
  /** The value, or the name of the object entity. */
  readonly object: string;
  readonly objectIsEntity?: boolean;
  readonly statement: string;
  readonly validFrom: string | null;
  readonly validTo: string | null;
};

/** A fact a text states. What is left out is not compared; a date that is null must be unknown. */
export type ExpectedFact = {
  readonly subject: {
    readonly type: string;
    readonly name?: string | undefined;
    /** Parts the name must hold, where the text does not fix its wording. */
    readonly name_contains?: readonly string[] | undefined;
  };
  readonly predicate: string;
  readonly object_contains: readonly string[];
  readonly valid_from?: string | null | undefined;
  readonly valid_to?: string | null | undefined;
};

/** Whether a text holds a part, whatever the case. */
export const holds = (whole: string, part: string): boolean =>
  whole.toLowerCase().includes(part.toLowerCase());

/** Whether two dates are the same moment, a calendar date being its midnight in UTC. */
function isSameDate(expected: string | null, read: string | null): boolean {
  if (expected === null || read === null) return expected === read;
  const [first, second] = [parseDateInput(expected), parseDateInput(read)];
  return first.ok && second.ok && first.value === second.value;
}

function matches(expected: ExpectedFact, fact: ReadFact): boolean {
  const { name, name_contains = [] } = expected.subject;
  return (
    expected.subject.type === fact.subject.type &&
    (name === undefined || normaliseEntityName(name) === normaliseEntityName(fact.subject.name)) &&
    name_contains.every((part) => holds(fact.subject.name, part)) &&
    expected.predicate === fact.predicate &&
    expected.object_contains.every((part) => holds(fact.object, part)) &&
    (expected.valid_from === undefined || isSameDate(expected.valid_from, fact.validFrom)) &&
    (expected.valid_to === undefined || isSameDate(expected.valid_to, fact.validTo))
  );
}

/** The expected facts not read, and the read facts not expected. Each is matched at most once. */
export function compareFacts(
  expected: readonly ExpectedFact[],
  read: readonly ReadFact[],
): { readonly missing: readonly ExpectedFact[]; readonly unexpected: readonly ReadFact[] } {
  const missing = [...expected];
  const unexpected: ReadFact[] = [];
  for (const fact of read) {
    const index = missing.findIndex((candidate) => matches(candidate, fact));
    if (index === -1) unexpected.push(fact);
    else missing.splice(index, 1);
  }
  return { missing, unexpected };
}

/** A read fact in one line. */
export function describeFact(fact: ReadFact): string {
  const dates = `${fact.validFrom?.slice(0, 10) ?? '-'} to ${fact.validTo?.slice(0, 10) ?? '-'}`;
  return `${fact.subject.type} "${fact.subject.name}" ${fact.predicate} "${fact.object}" (${dates})`;
}
