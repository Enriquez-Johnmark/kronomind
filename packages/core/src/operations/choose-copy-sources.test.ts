import { describe, expect, it } from 'vitest';
import type { AccessLabel, SourceId } from '../fact.ts';
import { chooseCopySources } from './choose-copy-sources.ts';

function source(id: SourceId, accessLabel: AccessLabel | null) {
  return { id, accessLabel };
}

describe('chooseCopySources', () => {
  it.each([
    ['an open explanation of an open fact', [null], null, true],
    ['a labelled explanation of an open fact', [null], 'desk:billing', true],
    [
      'an explanation with one of the labels of the fact',
      ['desk:sales', 'desk:billing'],
      'desk:billing',
      true,
    ],
    ['an open explanation of a labelled fact', ['desk:billing'], null, false],
    ['an explanation with another label than the fact', ['desk:billing'], 'desk:sales', false],
  ])('for %s', (_, labels, explanation, isAttached) => {
    const originals = labels.map((label, index) => source(`s-${index}`, label));

    const chosen = chooseCopySources(originals, source('s-why', explanation));

    expect(chosen).toEqual([...originals.map(({ id }) => id), ...(isAttached ? ['s-why'] : [])]);
  });
});
