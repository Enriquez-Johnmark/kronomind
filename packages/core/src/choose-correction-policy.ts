import type { CorrectionPolicy, Domain } from './domain.ts';

/**
 * Says which correction policy applies to the facts of a predicate: its own where it names one,
 * and the domain's otherwise (ADR 0046). An entity merge has no predicate and follows the domain.
 */
export function chooseCorrectionPolicy(domain: Domain, predicateName: string): CorrectionPolicy {
  const predicate = domain.predicates.find(({ name }) => name === predicateName);
  return predicate?.correctionPolicy ?? domain.correctionPolicy;
}
