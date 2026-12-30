// Has the real model read the invented notes of FL-161 and prints what each run scored. Run by hand:
// it spends tokens. It sits in src for the reason `record-extraction.ts` gives.
import { loadPersonalNotes, PERSONAL_NOTES_PATH } from '../evals/personal-note.ts';
import {
  NOTE_RECORD_COMMAND,
  NOTE_RECORDINGS_DIRECTORY,
  readPersonalNotes,
} from '../evals/read-personal-notes.ts';
import { formatNoteReport } from '../evals/score-personal-notes.ts';
import { exitAfterWriting } from './exit-after-writing.ts';
import { measureRealModel } from './measure-real-model.ts';

const loaded = loadPersonalNotes(PERSONAL_NOTES_PATH);
const notes = loaded.ok
  ? loaded.value
  : await exitAfterWriting(process.stderr, `${loaded.error.message}\n`, 1);

await measureRealModel({
  what: 'personal notes',
  recordingsDirectory: NOTE_RECORDINGS_DIRECTORY,
  recordCommand: NOTE_RECORD_COMMAND,
  run: async (llm) => {
    const score = await readPersonalNotes(notes, llm);
    return {
      report: formatNoteReport(score),
      nothingReadBecause: score.notesFailed === score.notes ? (score.problems[0] ?? 'No note.') : null,
    };
  },
});
