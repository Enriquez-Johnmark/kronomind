import type { Domain } from '../domain.ts';

/** The names of the domain's single-valued predicates, which a merge checks the single-value rule for. */
export function singleValuedPredicatesOf(domain: Domain): readonly string[] {
  return domain.predicates
    .filter((predicate) => predicate.cardinality === 'single')
    .map((predicate) => predicate.name);
}
