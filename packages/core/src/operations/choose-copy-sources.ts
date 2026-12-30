import type { Source, SourceId } from '../fact.ts';

type LabelledSource = Pick<Source, 'id' | 'accessLabel'>;

/**
 * The sources of a copy that takes a fact's place: the fact's own, and the source that explains the
 * change where that lets nobody new read the fact. A fact is visible through any one of its
 * sources (ADR 0031), and an explanation says why the fact changed, not that it was true, so an
 * open one must not open a labelled fact (ADR 0048). The audit entry names it either way.
 */
export function chooseCopySources(
  originals: readonly LabelledSource[],
  explanation: LabelledSource,
): readonly [SourceId, ...SourceId[]] {
  const widens = !originals.some(
    ({ accessLabel }) => accessLabel === null || accessLabel === explanation.accessLabel,
  );
  const [first, ...others] = originals.map(({ id }) => id);
  if (first === undefined) return [explanation.id];
  return widens ? [first, ...others] : [first, ...others, explanation.id];
}
