// Has the real model read a set of texts several times over, because it does not answer the same way
// each time, and prints what each run scored. The answers of the last run are kept as recordings. It
// spends tokens. Shared by `record:support-texts` (FL-152) and `record:personal-notes` (FL-161).
import type { LlmClient } from '@kronomind/core';
import { createAnthropicLlmClient, createAnthropicMessageSender, DEFAULT_LLM_MODELS } from '@kronomind/llm';
import { createRecordingLlmClient } from '../evals/create-recording-llm-client.ts';
import { exitAfterWriting } from './exit-after-writing.ts';

const RUNS = 5;

/** What one run over the texts gave: its report, and why nothing was read if nothing was. */
export type MeasuredRun = { readonly report: string; readonly nothingReadBecause: string | null };

/** Measures the extraction model, and ends the process with 1 when there is no key or nothing was read. */
export async function measureRealModel(options: {
  /** What is read, as the messages call it. */
  readonly what: string;
  readonly recordingsDirectory: string;
  readonly recordCommand: string;
  readonly run: (llm: LlmClient) => Promise<MeasuredRun>;
}): Promise<void> {
  const givenKey = process.env.ANTHROPIC_API_KEY;
  const apiKey =
    givenKey !== undefined && givenKey !== ''
      ? givenKey
      : await exitAfterWriting(
          process.stderr,
          `ANTHROPIC_API_KEY is not set. Set it to record the ${options.what}; nothing was recorded.\n`,
          1,
        );
  const used = { calls: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
  const inner = createAnthropicLlmClient({
    apiKey,
    models: DEFAULT_LLM_MODELS,
    logUsage: (report) => {
      used.calls += 1;
      used.input += report.inputTokens;
      used.output += report.outputTokens;
      used.cacheRead += report.cacheReadTokens;
      used.cacheWrite += report.cacheWriteTokens;
    },
    sendMessage: createAnthropicMessageSender(),
  });
  const llm = createRecordingLlmClient({
    directory: options.recordingsDirectory,
    modelLabel: DEFAULT_LLM_MODELS.extraction,
    recordCommand: options.recordCommand,
    mode: 'record',
    inner,
  });
  for (let run = 1; run <= RUNS; run += 1) {
    const { report, nothingReadBecause } = await options.run(llm);
    // A run in which nothing was read says nothing about the model, such as one with a refused key.
    if (nothingReadBecause !== null)
      await exitAfterWriting(
        process.stderr,
        `Nothing was read, so nothing was measured. ${nothingReadBecause}\n`,
        1,
      );
    process.stdout.write(`Run ${run} of ${RUNS}, ${DEFAULT_LLM_MODELS.extraction}\n${report}\n\n`);
  }
  process.stdout.write(`tokens: ${JSON.stringify(used)}\n`);
}
