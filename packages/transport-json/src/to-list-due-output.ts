import type { DueListResult } from '@kronomind/graph-rag';
import { z } from 'zod';
import { FactOutputSchema, toFactOutput } from './to-fact-output.ts';

/** What `list_due` answers, in the field names of MCP-TOOLS.md. */
export const ListDueOutputSchema = z.object({
  today: z.string(),
  until: z.string(),
  due: z.array(
    z.object({
      name: z.string(),
      due_on: z.string(),
      is_late: z.boolean(),
      facts: z.array(FactOutputSchema),
    }),
  ),
  undated: z.array(z.object({ name: z.string(), facts: z.array(FactOutputSchema) })),
});

/** Translates a due list into the tool output. */
export function toListDueOutput(result: DueListResult): z.infer<typeof ListDueOutputSchema> {
  return {
    today: result.today,
    until: result.until,
    due: result.due.map(({ entity, dueOn, isLate, facts }) => ({
      name: entity.name,
      due_on: dueOn,
      is_late: isLate,
      facts: facts.map(toFactOutput),
    })),
    undated: result.undated.map(({ entity, facts }) => ({
      name: entity.name,
      facts: facts.map(toFactOutput),
    })),
  };
}
