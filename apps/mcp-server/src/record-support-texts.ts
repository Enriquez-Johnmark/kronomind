// Has the real model read the support texts of FL-152, several times over, because it does not
// answer the same way each time, and prints what each run scored. The answers of the last run are
// kept as the recordings `pnpm check` replays. Run by hand: it spends tokens. It sits in src for the
// reason `record-extraction.ts` gives.
import { createAnthropicLlmClient, createAnthropicMessageSender, DEFAULT_LLM_MODELS } from '@kronomind/llm';
import { createRecordingLlmClient } from '../evals/create-recording-llm-client.ts';
import {
  readSupportTexts,
  SUPPORT_RECORD_COMMAND,
  SUPPORT_RECORDINGS_DIRECTORY,
} from '../evals/read-support-texts.ts';
import { formatSupportReport } from '../evals/score-support-texts.ts';
import { loadSupportTexts, SUPPORT_TEXTS_PATH } from '../evals/support-text.ts';
import { exitAfterWriting } from './exit-after-writing.ts';

const RUNS = 5;

const givenKey = process.env.ANTHROPIC_API_KEY;
const apiKey =
  givenKey !== undefined && givenKey !== ''
    ? givenKey
    : await exitAfterWriting(
        process.stderr,
        'ANTHROPIC_API_KEY is not set. Set it to record the support texts; nothing was recorded.\n',
        1,
      );

const loaded = loadSupportTexts(SUPPORT_TEXTS_PATH);
const texts = loaded.ok
  ? loaded.value
  : await exitAfterWriting(process.stderr, `${loaded.error.message}\n`, 1);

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
  directory: SUPPORT_RECORDINGS_DIRECTORY,
  modelLabel: DEFAULT_LLM_MODELS.extraction,
  recordCommand: SUPPORT_RECORD_COMMAND,
  mode: 'record',
  inner,
});

for (let run = 1; run <= RUNS; run += 1) {
  const score = await readSupportTexts(texts, llm);
  // A run in which no text was read says nothing about the model, such as one with a refused key.
  if (score.textsFailed === score.texts)
    await exitAfterWriting(
      process.stderr,
      `No text was read, so nothing was measured. ${score.problems[0]}\n`,
      1,
    );
  process.stdout.write(
    `Run ${run} of ${RUNS}, ${DEFAULT_LLM_MODELS.extraction}\n${formatSupportReport(score)}\n\n`,
  );
}
process.stdout.write(`tokens: ${JSON.stringify(used)}\n`);
