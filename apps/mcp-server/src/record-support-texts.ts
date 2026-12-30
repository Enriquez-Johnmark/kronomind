// Has the real model read the support texts of FL-152 and prints what each run scored. Run by hand:
// it spends tokens. It sits in src for the reason `record-extraction.ts` gives.
import {
  readSupportTexts,
  SUPPORT_RECORD_COMMAND,
  SUPPORT_RECORDINGS_DIRECTORY,
} from '../evals/read-support-texts.ts';
import { formatSupportReport } from '../evals/score-support-texts.ts';
import { loadSupportTexts, SUPPORT_TEXTS_PATH } from '../evals/support-text.ts';
import { exitAfterWriting } from './exit-after-writing.ts';
import { measureRealModel } from './measure-real-model.ts';

const loaded = loadSupportTexts(SUPPORT_TEXTS_PATH);
const texts = loaded.ok
  ? loaded.value
  : await exitAfterWriting(process.stderr, `${loaded.error.message}\n`, 1);

await measureRealModel({
  what: 'support texts',
  recordingsDirectory: SUPPORT_RECORDINGS_DIRECTORY,
  recordCommand: SUPPORT_RECORD_COMMAND,
  run: async (llm) => {
    const score = await readSupportTexts(texts, llm);
    return {
      report: formatSupportReport(score),
      nothingReadBecause: score.textsFailed === score.texts ? (score.problems[0] ?? 'No text.') : null,
    };
  },
});
