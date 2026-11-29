import { ANNOTATION_KINDS, type FactWithSources } from '@kronomind/core';
import { z } from 'zod';

/**
 * FL-116, ADR 0036: one annotation of a fact, with its text, which goes with the fact wherever
 * it goes (45 CFR 164.526(d)(5)). A purged text is the marker.
 */
export const AnnotationOutputSchema = z.object({
  annotation_id: z.string(),
  kind: z.enum(ANNOTATION_KINDS),
  text: z.string().nullable(),
  recorded_at: z.string(),
});

/** Every annotation of a fact as the tools and the API give it, oldest first. */
export function toAnnotationOutputs(
  found: Pick<FactWithSources, 'annotations'>,
): z.infer<typeof AnnotationOutputSchema>[] {
  return found.annotations.map(({ annotation, source }) => ({
    annotation_id: annotation.id,
    kind: annotation.kind,
    text: source.content,
    recorded_at: annotation.createdAt,
  }));
}
