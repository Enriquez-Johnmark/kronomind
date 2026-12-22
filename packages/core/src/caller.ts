import { z } from 'zod';
import { AccessLabelSchema, NamespaceSchema } from './fact.ts';
import { TimestampSchema } from './timestamp.ts';

/**
 * EPIC-15, ADR 0030. A caller: a person or a program that uses memory through the API, in
 * one namespace (ADR 0011), with the access labels it was created with (ADR 0031) and, if so,
 * as an approver (ADR 0042). It is never edited; revoking it records when.
 */
export const CallerSchema = z
  .strictObject({
    id: z.string().min(1),
    namespace: NamespaceSchema,
    /** For people: who or what this caller is. */
    name: z.string().min(1),
    accessLabels: z.array(AccessLabelSchema).readonly(),
    /** Whether it may approve or reject proposals through the API, never its own (ADR 0042). */
    canApprove: z.boolean(),
    createdAt: TimestampSchema,
    revokedAt: TimestampSchema.nullable(),
  })
  .readonly();
export type Caller = z.infer<typeof CallerSchema>;

/** One token of a caller, kept only as the SHA-256 digest of the token (ADR 0030). */
export const CallerTokenSchema = z
  .strictObject({
    id: z.string().min(1),
    callerId: z.string().min(1),
    namespace: NamespaceSchema,
    digest: z.string().regex(/^[0-9a-f]{64}$/u),
    createdAt: TimestampSchema,
    revokedAt: TimestampSchema.nullable(),
  })
  .readonly();
export type CallerToken = z.infer<typeof CallerTokenSchema>;
