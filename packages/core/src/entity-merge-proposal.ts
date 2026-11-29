import { z } from 'zod';
import { ReasonCodeSchema } from './audit.ts';
import { EntityIdSchema, NamespaceSchema } from './fact.ts';
import { TimestampSchema } from './timestamp.ts';

/**
 * FL-117, ADR 0037. A merge of two entities held for a person under the correction policy
 * `human_approval`: approving it merges `fromEntityId` into `intoEntityId`, reversibly; rejecting
 * it changes nothing, and the pair is not proposed again. Decided once.
 */
export const EntityMergeProposalSchema = z
  .strictObject({
    id: z.string().min(1),
    namespace: NamespaceSchema,
    fromEntityId: EntityIdSchema,
    intoEntityId: EntityIdSchema,
    reasonCode: ReasonCodeSchema,
    proposedAt: TimestampSchema,
    state: z.enum(['pending', 'approved', 'rejected']),
    decidedAt: TimestampSchema.nullable(),
  })
  .readonly();
export type EntityMergeProposal = z.infer<typeof EntityMergeProposalSchema>;
