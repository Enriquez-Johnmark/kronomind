// Records the model's answers for the extraction cases: every case runs through `remember`
// with the real Anthropic client, wrapped in record mode, and each answer is written as a
// recording that `pnpm check` then replays. Run by hand: it spends tokens. It sits in src,
// not evals, because it builds the Anthropic client, and the boundary lint keeps evals from
// importing src (the precedent of print-retrieval-eval.ts, FL-033). main.ts never loads it.
import { softwareDevelopmentDomain } from '@kronomind/graph-rag';
import { createRecordingLlmClient } from '../evals/create-recording-llm-client.ts';
import { EXTRACTION_CASES_DIRECTORY, loadExtractionCases } from '../evals/extraction-case.ts';
import {
  createRememberExtraction,
  EXTRACTION_RECORD_COMMAND,
  EXTRACTION_RECORDINGS_DIRECTORY,
} from '../evals/remember-extraction.ts';
import { runExtractionEval } from '../evals/run-extraction-eval.ts';
import {
  createAnthropicLlmClient,
  createAnthropicMessageSender,
  DEFAULT_LLM_MODELS,
} from './create-anthropic-llm-client.ts';
import { exitAfterWriting } from './exit-after-writing.ts';

const givenKey = process.env.ANTHROPIC_API_KEY;
const apiKey =
  givenKey !== undefined && givenKey !== ''
    ? givenKey
    : await exitAfterWriting(
        process.stderr,
        'ANTHROPIC_API_KEY is not set. Set it to record the extraction cases; nothing was recorded.\n',
        1,
      );

const loaded = loadExtractionCases(EXTRACTION_CASES_DIRECTORY, softwareDevelopmentDomain);
const cases = loaded.ok
  ? loaded.value
  : await exitAfterWriting(process.stderr, `${loaded.error.message}\n`, 1);

const inner = createAnthropicLlmClient({
  apiKey,
  models: DEFAULT_LLM_MODELS,
  logUsage: (report) => process.stdout.write(`usage: ${JSON.stringify(report)}\n`),
  sendMessage: createAnthropicMessageSender(),
});
const llm = createRecordingLlmClient({
  directory: EXTRACTION_RECORDINGS_DIRECTORY,
  modelLabel: DEFAULT_LLM_MODELS.extraction,
  recordCommand: EXTRACTION_RECORD_COMMAND,
  mode: 'record',
  inner,
});

const { text } = await runExtractionEval(cases, createRememberExtraction(llm));
process.stdout.write(`${text}\n`);
