import type { FactHistoryEntry } from '@kronomind/graph-rag';
import { z } from 'zod';
import { FactOutputSchema, toFactOutput } from './to-fact-output.ts';

/** A fact's history, in the field names of MCP-TOOLS.md: each fact with its changes and the reason given. */
export const FactHistoryOutputSchema = z.object({
  entries: z.array(
    FactOutputSchema.extend({
      changes: z.array(
        z.object({
          operation: z.string(),
          action: z.string(),
          trigger: z.string(),
          reason_code: z.string(),
          explanation: z.string().nullable(),
          occurred_at: z.string(),
        }),
      ),
    }),
  ),
});

/** Translates a fact history into its output. */
export function toFactHistoryOutput(
  entries: readonly FactHistoryEntry[],
): z.infer<typeof FactHistoryOutputSchema> {
  return {
    entries: entries.map((entry) => ({
      ...toFactOutput(entry),
      changes: entry.auditEntries.map((change) => ({
        operation: change.operation,
        action: change.action,
        trigger: change.trigger,
        reason_code: change.reasonCode,
        explanation: change.explanation,
        occurred_at: change.occurredAt,
      })),
    })),
  };
}
