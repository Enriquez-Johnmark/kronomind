// The notes of FL-161: invented notes to oneself, with what a model should read from each. They
// measure what Q-99 asks, which the scenarios of FL-160 cannot.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { err, isTimeZone, ok, parseDateInput, type Result } from '@kronomind/core';
import { parse as parseYaml } from 'yaml';
import { z } from 'zod';

const TextSchema = z.string().min(1);
const DateTextSchema = z.string().refine((text) => parseDateInput(text).ok, { error: 'Expected a date.' });

const ExpectedFactSchema = z.strictObject({
  subject: z.strictObject({
    type: TextSchema,
    name: TextSchema.optional(),
    name_contains: z.array(TextSchema).min(1).optional(),
  }),
  predicate: TextSchema,
  /** Parts the object must hold. None where any object is right. */
  object_contains: z.array(TextSchema),
  /** Compared only where the note gives it. */
  valid_from: DateTextSchema.optional(),
});

const PersonalNoteSchema = z.strictObject({
  name: TextSchema,
  /** When the note is taken to be written. */
  observed_at: DateTextSchema,
  time_zone: TextSchema.refine(isTimeZone, { error: 'Expected a time zone.' }).optional(),
  text: TextSchema,
  /** Names of people, which no commitment or deal may be named with. */
  people: z.array(TextSchema).default([]),
  /** Words of what is only an idea, which no commitment may be named with. */
  ideas: z.array(TextSchema).default([]),
  /** Words that must be in no fact at all. */
  private: z.array(TextSchema).default([]),
  /** The commitment the note speaks of, shared by the notes that speak of the same one. */
  commitment: TextSchema.optional(),
  facts: z.array(ExpectedFactSchema),
  /** Facts a reader could fairly add, counted neither way. */
  also_fine: z.array(ExpectedFactSchema).default([]),
});
export type PersonalNote = z.infer<typeof PersonalNoteSchema>;

/** Where the notes are. */
export const PERSONAL_NOTES_PATH = join(import.meta.dirname, 'personal-notes.yaml');

/** Reads the notes, or says what is wrong with the file. */
export function loadPersonalNotes(path: string): Result<readonly PersonalNote[]> {
  const parsed = z.array(PersonalNoteSchema).safeParse(parseYaml(readFileSync(path, 'utf8')));
  if (!parsed.success)
    return err('invalid_input', `The notes are not valid. ${z.prettifyError(parsed.error)}`);
  return ok(parsed.data);
}
