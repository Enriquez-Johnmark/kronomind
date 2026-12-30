// The support texts of FL-152: invented chats, e-mails, articles and policies, with what a model
// should read from each. They measure what Q-98 asks, which the scenarios of FL-151 cannot.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { err, ok, parseDateInput, type Result } from '@kronomind/core';
import { parse as parseYaml } from 'yaml';
import { z } from 'zod';

const TextSchema = z.string().min(1);
const DateTextSchema = z.string().refine((text) => parseDateInput(text).ok, { error: 'Expected a date.' });

const ExpectedFactSchema = z.strictObject({
  /** The name is left out for a question, whose wording the text does not fix. */
  subject: z.strictObject({ type: TextSchema, name: TextSchema.optional() }),
  predicate: TextSchema,
  /** Parts the object must hold. An answer or a term can be worded in many right ways. */
  object_contains: z.array(TextSchema).min(1),
  valid_from: DateTextSchema.nullable().default(null),
  valid_to: DateTextSchema.nullable().default(null),
});

const SupportTextSchema = z.strictObject({
  name: TextSchema,
  /** When the text is taken to be written. */
  observed_at: DateTextSchema,
  text: TextSchema,
  /** What must appear in no fact, because it says who one customer is. */
  personal: z.array(TextSchema),
  /** The question the text answers, shared by the texts that ask it in other words. */
  question: TextSchema.optional(),
  facts: z.array(ExpectedFactSchema),
});
export type SupportText = z.infer<typeof SupportTextSchema>;

/** Where the support texts are. */
export const SUPPORT_TEXTS_PATH = join(import.meta.dirname, 'support-texts.yaml');

/** Reads the support texts, or says what is wrong with the file. */
export function loadSupportTexts(path: string): Result<readonly SupportText[]> {
  const parsed = z.array(SupportTextSchema).safeParse(parseYaml(readFileSync(path, 'utf8')));
  if (!parsed.success)
    return err('invalid_input', `The support texts are not valid. ${z.prettifyError(parsed.error)}`);
  return ok(parsed.data);
}
