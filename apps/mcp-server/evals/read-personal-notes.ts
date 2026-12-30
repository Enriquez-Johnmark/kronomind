// One run over the notes of FL-161: each note goes through `remember` on empty memory of the
// personal business domain, and what it recorded is scored.
import { join } from 'node:path';
import { personalBusinessDomain } from '@kronomind/adapters';
import type { LlmClient } from '@kronomind/core';
import type { PersonalNote } from './personal-note.ts';
import { readFactsOfText } from './read-facts-of-text.ts';
import { type NoteScore, scorePersonalNotes } from './score-personal-notes.ts';

/** Where the recordings of the notes are. */
export const NOTE_RECORDINGS_DIRECTORY = join(import.meta.dirname, 'recordings', 'personal-notes');

/** The command that records them, named by the error for a missing recording. */
export const NOTE_RECORD_COMMAND = 'pnpm --filter @kronomind/mcp-server run record:personal-notes';

/** Reads every note once, all at the same time because each has a memory of its own, and scores the run. */
export async function readPersonalNotes(notes: readonly PersonalNote[], llm: LlmClient): Promise<NoteScore> {
  const deps = { domain: personalBusinessDomain, llm };
  return scorePersonalNotes(
    await Promise.all(
      notes.map(async (note) => ({
        note,
        ...(await readFactsOfText(
          { text: note.text, observedAt: note.observed_at, timeZone: note.time_zone },
          deps,
        )),
      })),
    ),
  );
}
