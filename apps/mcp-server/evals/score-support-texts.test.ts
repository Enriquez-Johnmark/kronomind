import { describe, expect, it } from 'vitest';
import type { SupportText } from './support-text.ts';
import type { ReadFact } from './compare-read-facts.ts';
import { formatSupportReport, scoreSupportTexts } from './score-support-texts.ts';

const EXPORT_FACT: ReadFact = {
  subject: { type: 'question', name: 'How do I export my invoices?' },
  predicate: 'has_answer',
  object: 'Reports, Invoices',
  statement: 'Invoices are exported from Reports.',
  validFrom: '2026-04-01T00:00:00.000Z',
  validTo: null,
};

function text(given: Partial<SupportText> = {}): SupportText {
  return {
    name: 'an invented text',
    observed_at: '2026-04-02',
    text: 'Marta asks how to export invoices.',
    personal: ['Marta'],
    facts: [
      {
        subject: { type: 'question' },
        predicate: 'has_answer',
        object_contains: ['reports'],
        valid_from: '2026-04-01',
        valid_to: null,
      },
    ],
    ...given,
  };
}

describe('scoreSupportTexts', () => {
  it('counts a fact as found when its object holds each expected part, whatever the wording', () => {
    const score = scoreSupportTexts([{ text: text(), read: [EXPORT_FACT] }]);

    expect(score).toMatchObject({ factsExpected: 1, factsFound: 1, factsUnexpected: 0, textsFailed: 0 });
  });

  it.each([
    ['another object', { object: 'Settings, Billing' }],
    ['another start', { validFrom: null }],
    ['an end that was not given', { validTo: '2026-05-01T00:00:00.000Z' }],
    ['another entity type', { subject: { type: 'customer', name: 'Customer/C-1' } }],
    ['another predicate', { predicate: 'has_terms' }],
  ])('counts a fact with %s as missing and unexpected', (_, change) => {
    const score = scoreSupportTexts([{ text: text(), read: [{ ...EXPORT_FACT, ...change }] }]);

    expect(score).toMatchObject({ factsFound: 0, factsUnexpected: 1 });
  });

  it('compares the name of a subject where the text gives one, without its case', () => {
    const [expected] = text().facts;
    if (expected === undefined) throw new Error('No fact.');
    const named = text({
      facts: [{ ...expected, subject: { type: 'question', name: 'how do i EXPORT my invoices?' } }],
    });
    const other = text({ facts: [{ ...expected, subject: { type: 'question', name: 'Another?' } }] });

    expect(scoreSupportTexts([{ text: named, read: [EXPORT_FACT] }]).factsFound).toBe(1);
    expect(scoreSupportTexts([{ text: other, read: [EXPORT_FACT] }]).factsFound).toBe(0);
  });

  it('tells a personal detail in the name of an entity from one elsewhere in a fact', () => {
    const inName = { ...EXPORT_FACT, subject: { type: 'question', name: 'How does MARTA export?' } };
    const inStatement = { ...EXPORT_FACT, statement: 'Marta exports from Reports.' };
    const inObjectEntity = { ...EXPORT_FACT, object: 'Marta Ltd', objectIsEntity: true };

    const score = scoreSupportTexts([
      { text: text({ name: 'in a name' }), read: [inName] },
      { text: text({ name: 'in a statement' }), read: [inStatement] },
      { text: text({ name: 'in an object entity' }), read: [inObjectEntity] },
      { text: text({ name: 'nowhere' }), read: [EXPORT_FACT] },
      { text: text({ name: 'has none to leak', personal: [] }), read: [inName] },
    ]);

    expect(score.textsWithPersonalDetails).toBe(4);
    expect(score.personalInNames).toEqual(['in a name', 'in an object entity']);
    expect(score.personalElsewhere).toEqual(['in a statement']);
  });

  it('counts a question as one only when every text of its group gives it the same name', () => {
    const renamed = { ...EXPORT_FACT, subject: { type: 'question', name: 'Where are my invoices?' } };
    const grouped = (question: string) => text({ question });

    const score = scoreSupportTexts([
      { text: grouped('export'), read: [EXPORT_FACT] },
      { text: grouped('export'), read: [renamed] },
      { text: grouped('password'), read: [EXPORT_FACT] },
      { text: grouped('password'), read: [EXPORT_FACT] },
      { text: grouped('unread'), read: [EXPORT_FACT] },
      { text: grouped('unread'), read: [] },
    ]);

    expect(score.questions).toEqual([
      { question: 'export', names: ['How do I export my invoices?', 'Where are my invoices?'], isOne: false },
      { question: 'password', names: ['How do I export my invoices?'], isOne: true },
      { question: 'unread', names: ['How do I export my invoices?'], isOne: false },
    ]);
  });

  it('counts a text whose reading failed, and keeps the reason', () => {
    const score = scoreSupportTexts([{ text: text(), read: null, failure: 'HTTP status 401.' }]);

    expect(score).toMatchObject({ textsFailed: 1, factsExpected: 1, factsFound: 0 });
    expect(score.problems[0]).toContain('reading failed: HTTP status 401.');
  });

  it('prints each measure and what went wrong in each text', () => {
    const report = formatSupportReport(
      scoreSupportTexts([
        { text: text({ name: 'good' }), read: [EXPORT_FACT] },
        { text: text({ name: 'bad' }), read: [{ ...EXPORT_FACT, object: 'Marta knows' }] },
      ]),
    );

    expect(report).toContain('Facts found: 1 of 2. Unexpected facts: 1.');
    expect(report).toContain('Texts with a personal detail in the name of an entity: 0 of 2.');
    expect(report).toContain('Texts with one elsewhere in a fact: 1 of 2.');
    expect(report).toContain('bad: missing has_answer [reports]');
    expect(report).not.toContain('good:');
  });
});
