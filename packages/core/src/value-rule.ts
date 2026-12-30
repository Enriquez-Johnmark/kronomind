import type { Domain } from './domain.ts';
import { isCalendarDate } from './timestamp.ts';

type ValueRule = NonNullable<Domain['predicates'][number]['valueRule']>;
/** What of a fact's object the check reads: a resolved object and one still given by name both fit. */
type CheckedObject =
  | { readonly kind: 'entity' }
  | { readonly kind: 'value'; readonly value: string; readonly unit?: string };

/** What a value rule accepts, as the end of a sentence that starts with "It takes". */
export function describeValueRule(rule: ValueRule): string {
  return rule.kind === 'calendar_date'
    ? 'a calendar date written as 2026-03-15'
    : `one of these values: ${rule.values.join(', ')}`;
}

function isAccepted(rule: ValueRule, object: CheckedObject): boolean {
  if (object.kind === 'entity' || object.unit !== undefined) return false;
  return rule.kind === 'calendar_date' ? isCalendarDate(object.value) : rule.values.includes(object.value);
}

/**
 * Says what is wrong with the object of a fact under its predicate's value rule, or returns null
 * (FL-156, ADR 0050). A predicate with no rule, or one the domain does not have, takes any object.
 */
export function findValueProblem(
  domain: Domain,
  { predicate: predicateName, object }: { readonly predicate: string; readonly object: CheckedObject },
): string | null {
  const rule = domain.predicates.find((predicate) => predicate.name === predicateName)?.valueRule;
  if (rule === undefined || isAccepted(rule, object)) return null;
  const given = object.kind === 'entity' ? 'an entity' : `"${object.value}"`;
  const unit = object.kind === 'value' && object.unit !== undefined ? ` with the unit "${object.unit}"` : '';
  return `The predicate "${predicateName}" takes ${describeValueRule(rule)}, and ${given}${unit} was given.`;
}
