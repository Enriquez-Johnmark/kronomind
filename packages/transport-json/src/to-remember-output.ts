import type { RememberResult } from '@kronomind/graph-rag';
import { z } from 'zod';
import { RecordedFactOutputSchema, toRecordedFactOutput } from './to-recorded-fact-output.ts';

/** The longest text `remember` takes, from the MCP tool and the documents route alike (ADR 0043, 3; Q-97). */
export const REMEMBER_TEXT_LIMIT = 20_000;

/** What remembering a text answers, in the field names of MCP-TOOLS.md. */
export const RememberOutputSchema = z.object({
  facts: z.array(RecordedFactOutputSchema),
  skipped: z.array(
    z.object({
      statement: z.string(),
      reason: z.enum([
        'conflicts_with_stored_fact',
        'conflicts_within_text',
        'proposal_stored',
        'value_not_accepted',
      ]),
      conflicting_fact_ids: z.array(z.string()),
      /** The proposal stored in its place under human_approval (FL-070), or null. */
      proposal_id: z.string().nullable(),
    }),
  ),
});

/** Translates what `remember` returned into the output of the MCP tool and of the documents route. */
export function toRememberOutput(result: RememberResult): z.infer<typeof RememberOutputSchema> {
  return {
    facts: result.facts.map(toRecordedFactOutput),
    skipped: result.skipped.map((skipped) => ({
      statement: skipped.statement,
      reason: skipped.reason,
      conflicting_fact_ids: [...skipped.conflictingFactIds],
      proposal_id: skipped.proposalId,
    })),
  };
}
