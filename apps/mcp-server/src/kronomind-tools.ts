import type { Domain } from '@kronomind/core';
import type { RegisterTool } from './create-kronomind-server.ts';
import { registerGetFactHistoryTool } from './get-fact-history-tool.ts';
import { registerGiveFeedbackTool } from './give-feedback-tool.ts';
import { registerInvalidateFactTool } from './invalidate-fact-tool.ts';
import { registerListDueTool } from './list-due-tool.ts';
import { registerRecallTool } from './recall-tool.ts';
import { registerRecordFactTool } from './record-fact-tool.ts';
import { registerRememberTool } from './remember-tool.ts';

/** The tools of every domain, in the order `tools/list` returns them. */
export const KRONOMIND_TOOLS: readonly RegisterTool[] = [
  registerRecallTool,
  registerRememberTool,
  registerRecordFactTool,
  registerInvalidateFactTool,
  registerGetFactHistoryTool,
  registerGiveFeedbackTool,
];

/**
 * The tools a server lists: those of every domain, and `list_due` after them where the domain has a
 * due list, since a host sends each tool to the model and elsewhere it could answer nothing (ADR 0051).
 */
export function chooseTools(domain: Domain): readonly RegisterTool[] {
  return domain.dueList === undefined ? KRONOMIND_TOOLS : [...KRONOMIND_TOOLS, registerListDueTool];
}
