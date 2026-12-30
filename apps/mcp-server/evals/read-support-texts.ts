// One run over the support texts of FL-152: each text goes through `remember` on empty memory of the
// customer support domain, and what it recorded is scored.
import { join } from 'node:path';
import { customerSupportDomain } from '@kronomind/adapters';
import type { LlmClient } from '@kronomind/core';
import { readFactsOfText } from './read-facts-of-text.ts';
import { type SupportScore, scoreSupportTexts } from './score-support-texts.ts';
import type { SupportText } from './support-text.ts';

/** Where the recordings of the support texts are. */
export const SUPPORT_RECORDINGS_DIRECTORY = join(import.meta.dirname, 'recordings', 'support-texts');

/** The command that records them, named by the error for a missing recording. */
export const SUPPORT_RECORD_COMMAND = 'pnpm --filter @kronomind/mcp-server run record:support-texts';

/** Reads every text once, all at the same time because each has a memory of its own, and scores the run. */
export async function readSupportTexts(texts: readonly SupportText[], llm: LlmClient): Promise<SupportScore> {
  const deps = { domain: customerSupportDomain, llm };
  return scoreSupportTexts(
    await Promise.all(
      texts.map(async (text) => ({
        text,
        ...(await readFactsOfText({ text: text.text, observedAt: text.observed_at }, deps)),
      })),
    ),
  );
}
