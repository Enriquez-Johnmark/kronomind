import { listDue } from '@kronomind/graph-rag';
import { ListDueOutputSchema, toListDueOutput } from '@kronomind/transport-json';
import { z } from 'zod';
import type { RegisterTool } from './create-kronomind-server.ts';
import { toToolError } from './to-tool-error.ts';
import { toToolSuccess } from './to-tool-success.ts';

/** Registers `list_due`: what is unfinished and due, and what is late (FL-159). Read-only. */
export const registerListDueTool: RegisterTool = (server, deps) => {
  const entityType = deps.domain.dueList?.entityType ?? 'thing';
  server.registerTool(
    'list_due',
    {
      title: 'List what is due',
      description: `Lists every unfinished ${entityType} due up to a day, the late ones included, soonest first, and apart from them those with no day. Use it, not recall, to answer what is due or late: recall may leave some out. Days are counted in the owner's time zone; the answer says which day today is.`,
      inputSchema: z.object({
        until: z
          .string()
          .optional()
          .describe(
            'The last day to include, such as 2026-03-15. Left out: today, so only what is due today or late.',
          ),
      }),
      outputSchema: ListDueOutputSchema,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ until }) => {
      const listed = await listDue(deps, { namespace: deps.namespace, until: until ?? null });
      return listed.ok ? toToolSuccess(toListDueOutput(listed.value)) : toToolError(listed.error);
    },
  );
};
