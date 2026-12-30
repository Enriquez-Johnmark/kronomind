import { z } from 'zod';

/** What happens when a conflict is found: it is resolved at once, or waits for a person. */
export const CorrectionPolicySchema = z.enum(['automatic', 'human_approval']);
export type CorrectionPolicy = z.infer<typeof CorrectionPolicySchema>;

/** Which objects a predicate's facts may have (ADR 0050): a day that exists, or a value of a fixed list. */
const ValueRuleSchema = z
  .discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('calendar_date') }).readonly(),
    z
      .strictObject({ kind: z.literal('one_of'), values: z.array(z.string().min(1)).min(1).readonly() })
      .readonly(),
  ])
  .readonly();

/** One named relationship a fact can assert, and whether a subject can hold one value of it at a time. */
export const PredicateDefinitionSchema = z
  .strictObject({
    name: z.string().min(1),
    description: z.string().min(1),
    /** A single-valued predicate has one value per subject at any moment. */
    cardinality: z.enum(['single', 'multi']),
    /** The correction policy of this predicate's facts, where it is not the domain's (ADR 0046). */
    correctionPolicy: CorrectionPolicySchema.exactOptional(),
    /** What the object must be. Left out, any object is accepted. */
    valueRule: ValueRuleSchema.exactOptional(),
  })
  .readonly();
export type PredicateDefinition = z.infer<typeof PredicateDefinitionSchema>;

/** What can be due in a domain, and when it is finished (ADR 0051). */
const DueListSchema = z
  .strictObject({
    /** The entity type that can be due. */
    entityType: z.string().min(1),
    /** The single-valued predicate that gives its day: its value rule is `calendar_date`. */
    datePredicate: z.string().min(1),
    /** The single-valued predicate that gives its state: its value rule is `one_of`. */
    statePredicate: z.string().min(1),
    /** The states in which it is no longer due. An entity with no state is unfinished. */
    finishedStates: z.array(z.string().min(1)).min(1).readonly(),
  })
  .readonly();

/** What is wrong with a due list in the domain that declares it, or null. */
function findDueListProblem(domain: {
  readonly entityTypes: readonly string[];
  readonly predicates: readonly PredicateDefinition[];
  readonly dueList?: z.infer<typeof DueListSchema>;
}): string | null {
  const { dueList } = domain;
  if (dueList === undefined) return null;
  const ruleOf = (name: string) =>
    domain.predicates.find((predicate) => predicate.name === name && predicate.cardinality === 'single')
      ?.valueRule;
  const stateRule = ruleOf(dueList.statePredicate);
  if (!domain.entityTypes.includes(dueList.entityType)) {
    return `The due list names the entity type "${dueList.entityType}", which the domain does not have.`;
  }
  if (ruleOf(dueList.datePredicate)?.kind !== 'calendar_date') {
    return `The due list needs "${dueList.datePredicate}" to be a single-valued predicate that takes a calendar date.`;
  }
  if (
    stateRule?.kind !== 'one_of' ||
    dueList.finishedStates.some((state) => !stateRule.values.includes(state))
  ) {
    return `The due list needs "${dueList.statePredicate}" to be a single-valued predicate that takes each finished state.`;
  }
  return null;
}

/** A field of use, as data: its entity types, its predicates, how to extract them, and how conflicts are settled. */
export const DomainSchema = z
  .strictObject({
    name: z.string().min(1),
    entityTypes: z.array(z.string().min(1)).min(1).readonly(),
    predicates: z.array(PredicateDefinitionSchema).readonly(),
    extractionInstructions: z.string(),
    /** What applies to a predicate that names no policy of its own, and to every entity merge. */
    correctionPolicy: CorrectionPolicySchema,
    /**
     * Whether two entities of different types are never the same, though their names are equal
     * (FL-158). Left out, one name is taken as one entity whatever type it is given.
     */
    keepsEntityTypesApart: z.boolean().exactOptional(),
    /** What can be due. Left out, nothing in the domain is ever due. */
    dueList: DueListSchema.exactOptional(),
  })
  .check((context) => {
    const seen = new Set<string>();
    for (const predicate of context.value.predicates) {
      if (seen.has(predicate.name)) {
        context.issues.push({
          code: 'custom',
          message: `The predicate "${predicate.name}" is defined more than once.`,
          input: context.value,
        });
      }
      seen.add(predicate.name);
    }
    const dueListProblem = findDueListProblem(context.value);
    if (dueListProblem !== null) {
      context.issues.push({ code: 'custom', message: dueListProblem, input: context.value });
    }
  })
  .readonly();
export type Domain = z.infer<typeof DomainSchema>;
