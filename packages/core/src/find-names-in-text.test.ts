import { describe, expect, it } from 'vitest';
import { createNameFinder } from './find-names-in-text.ts';

describe('createNameFinder', () => {
  it('finds a name whatever its case and spacing', () => {
    const holdsName = createNameFinder(['Anna Reyes']);

    expect(holdsName('I met ANNA  reyes on Monday.')).toBe(true);
    expect(holdsName('I met Anna\nReyes.')).toBe(true);
    expect(holdsName("Anna Reyes's quote")).toBe(true);
    expect(holdsName('I met Anna.')).toBe(false);
  });

  it('does not find a name inside a longer word', () => {
    const holdsName = createNameFinder(['Ann']);

    expect(holdsName('Anna sent the annual report to Joann.')).toBe(false);
    expect(holdsName('I called Ann.')).toBe(true);
  });

  it('finds a name written with a letter and a separate accent', () => {
    expect(createNameFinder(['José'])('jose\u0301 called')).toBe(true);
    expect(createNameFinder(['Jose'])('jose\u0301 called')).toBe(false);
  });

  it('takes brackets and other signs in a name as they are', () => {
    const holdsName = createNameFinder(['Anna Reyes (Northwind)', 'A.R.']);

    expect(holdsName('Anna Reyes (Northwind) called')).toBe(true);
    expect(holdsName('Anna Reyes (Contoso) called')).toBe(false);
    expect(holdsName('AxRx')).toBe(false);
  });

  it('finds nothing when no name is given, or only white space', () => {
    expect(createNameFinder([])('Anna')).toBe(false);
    expect(createNameFinder([' '])('Anna Reyes')).toBe(false);
  });
});
