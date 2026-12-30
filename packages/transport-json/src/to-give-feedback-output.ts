import { type FeedbackFollowUp, FeedbackSignalSchema } from '@kronomind/core';
import { z } from 'zod';

/** The longest comment feedback takes, from the MCP tool and the API's route alike. */
const FEEDBACK_COMMENT_LIMIT = 1000;

/** What a caller says about a recalled fact, in the field names of MCP-TOOLS.md. */
export const GiveFeedbackInputShape = {
  signal: FeedbackSignalSchema.describe(
    'right: confirmed. wrong: it was never true. outdated: it was true and no longer is.',
  ),
  comment: z
    .string()
    .min(1)
    .max(FEEDBACK_COMMENT_LIMIT)
    .optional()
    .describe('What was said, up to 1,000 characters. Kept as the source of the feedback.'),
};

/** What giving feedback answers, in the field names of MCP-TOOLS.md. */
export const GiveFeedbackOutputSchema = z.object({
  feedback_id: z.string(),
  follow_up: z.enum(['confidence_raised', 'confidence_lowered', 'retracted', 'ended', 'none']),
});

/** Translates what `giveFeedback` returned into the output of the MCP tool and of the feedback route. */
export function toGiveFeedbackOutput(given: {
  readonly feedbackId: string;
  readonly followUp: FeedbackFollowUp;
}): z.infer<typeof GiveFeedbackOutputSchema> {
  return { feedback_id: given.feedbackId, follow_up: given.followUp };
}
