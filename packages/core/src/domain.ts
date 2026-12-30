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

/** A field of use, as data: its entity types, its predicates, how to extract them, and how conflicts are settled. */
export const DomainSchema = z
  .strictObject({
    name: z.string().min(1),
    entityTypes: z.array(z.string().min(1)).min(1).readonly(),
    predicates: z.array(PredicateDefinitionSchema).readonly(),
    extractionInstructions: z.string(),
    /** What applies to a predicate that names no policy of its own, and to every entity merge. */
    correctionPolicy: CorrectionPolicySchema,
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
  })
  .readonly();
export type Domain = z.infer<typeof DomainSchema>;
