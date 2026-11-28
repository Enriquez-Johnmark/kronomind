import type { RecalledFact } from '@kronomind/graph-rag';
import { z } from 'zod';
import { FactOutputSchema, toFactOutput } from './to-fact-output.ts';

/** What recall returns, in the field names of MCP-TOOLS.md: the facts, best match first. */
export const RecallOutputSchema = z.object({
  facts: z.array(
    FactOutputSchema.extend({
      score: z.number(),
      archived_at: z
        .string()
        .nullable()
        .describe('When the fact was archived, or null when it is not archived.'),
    }),
  ),
});

/** Translates the facts recall found into its output. */
export function toRecallOutput(facts: readonly RecalledFact[]): z.infer<typeof RecallOutputSchema> {
  return {
    facts: facts.map((found) => ({
      ...toFactOutput(found),
      score: found.score,
      archived_at: found.archivedAt,
    })),
  };
}
