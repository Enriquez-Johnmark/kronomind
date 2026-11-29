import { z } from 'zod';
import { FactIdSchema, NamespaceSchema } from './fact.ts';
import { ERROR_CODES } from './result.ts';
import { TimestampSchema } from './timestamp.ts';

/**
 * EPIC-15, ADR 0032. What a read was: a recall, a fact's history, the list of pending proposals,
 * the answer to recording a fact (FL-114, Q-89), or a request refused before it read anything,
 * for a token that matches no caller (ADR 0033).
 */
export const READ_KINDS = ['recall', 'fact_history', 'list_proposals', 'record_fact', 'refused'] as const;
export type ReadKind = (typeof READ_KINDS)[number];

/** How a read ended: `ok`, the code of the error it answered, or `unauthorized` when it was refused. */
export const ReadOutcomeSchema = z.union([z.literal('ok'), z.literal('unauthorized'), z.enum(ERROR_CODES)]);
export type ReadOutcome = z.infer<typeof ReadOutcomeSchema>;

/**
 * EPIC-15, ADR 0032. One read by a caller of the API, or one refused request: who, when, what,
 * how it ended, and the identifiers of the facts it returned. No query text and no fact text, so
 * nothing in it is content. Never updated or deleted. A refused request has no caller and no
 * facts; every other read has a caller, since a read with no caller writes no record.
 */
export const ReadRecordSchema = z
  .strictObject({
    id: z.string().min(1),
    namespace: NamespaceSchema,
    callerId: z.string().min(1).nullable(),
    readAt: TimestampSchema,
    kind: z.enum(READ_KINDS),
    outcome: ReadOutcomeSchema,
    factIds: z.array(FactIdSchema).readonly(),
  })
  .readonly()
  .refine((record) => (record.kind === 'refused') === (record.callerId === null), {
    message: 'A refused request has no caller, and every other read has one.',
  })
  .refine(
    (record) =>
      record.kind !== 'refused' || (record.outcome === 'unauthorized' && record.factIds.length === 0),
    {
      message: 'A refused request is unauthorized and returned no facts.',
    },
  );
export type ReadRecord = z.infer<typeof ReadRecordSchema>;
