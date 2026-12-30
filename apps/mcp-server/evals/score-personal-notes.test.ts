import { personalBusinessDomain } from '@kronomind/adapters';
import { createScriptedLlm } from '@kronomind/core';
import { describe, expect, it } from 'vitest';
import type { ReadFact } from './compare-read-facts.ts';
import { loadPersonalNotes, PERSONAL_NOTES_PATH, type PersonalNote } from './personal-note.ts';
import { readPersonalNotes } from './read-personal-notes.ts';
import { formatNoteReport, scorePersonalNotes } from './score-personal-notes.ts';

const QUOTE = { type: 'commitment', name: 'Northwind website quote' } as const;
const DUE: ReadFact = {
  subject: QUOTE,
  predicate: 'due_on',
  object: '2027-01-08',
  statement: 'The Northwind website quote is due on 8 January 2027.',
  validFrom: null,
  validTo: null,
};
const PROMISED: ReadFact = {
  ...DUE,
  subject: { type: 'person', name: 'Me' },
  predicate: 'promised',
  object: QUOTE.name,
  objectIsEntity: true,
};

function note(given: Partial<PersonalNote> = {}): PersonalNote {
  return {
    name: 'an invented note',
    observed_at: '2027-01-04',
    text: 'I promised Anna the quote by Friday.',
    people: ['Anna'],
    ideas: [],
    private: [],
    facts: [
      {
        subject: { type: 'commitment', name_contains: ['northwind', 'quote'] },
        predicate: 'due_on',
        object_contains: ['2027-01-08'],
      },
    ],
    also_fine: [{ subject: { type: 'person', name: 'Me' }, predicate: 'promised', object_contains: [] }],
    ...given,
  };
}
const scoreOf = (read: readonly ReadFact[], given: Partial<PersonalNote> = {}) =>
  scorePersonalNotes([{ note: note(given), read }]);

describe('scorePersonalNotes', () => {
  it('counts a fact as found when the names hold each expected part, and one that is fine to add neither way', () => {
    const score = scoreOf([DUE, PROMISED]);

    expect(score).toMatchObject({ factsExpected: 1, factsFound: 1, factsUnexpected: 0, problems: [] });
  });

  it('counts a day that is wrong, missing or made up', () => {
    const nameOfNote = [note().name];

    expect(scoreOf([DUE]).daysWrong).toEqual({ of: 1, notes: [] });
    expect(scoreOf([{ ...DUE, object: '2027-01-09' }]).daysWrong.notes).toEqual(nameOfNote);
    expect(scoreOf([]).daysWrong.notes).toEqual(nameOfNote);
    expect(scoreOf([DUE], { facts: [] }).daysWrong.notes).toEqual(nameOfNote);
  });

  it('does not count a right day as wrong when only the name of the commitment is', () => {
    const score = scoreOf([{ ...DUE, subject: { type: 'commitment', name: 'website quote' } }]);

    expect(score).toMatchObject({ factsFound: 0, factsUnexpected: 1, daysWrong: { notes: [] } });
  });

  it('counts an idea stored as a commitment, from either side of a fact', () => {
    const ideas = { ideas: ['price list'] };
    const named = { type: 'commitment', name: 'Contoso price list' };

    expect(scoreOf([DUE], ideas).ideasStored).toEqual({ of: 1, notes: [] });
    expect(scoreOf([{ ...DUE, subject: named }], ideas).ideasStored.notes).toHaveLength(1);
    expect(scoreOf([{ ...PROMISED, object: named.name }], ideas).ideasStored.notes).toHaveLength(1);
    expect(scoreOf([DUE]).ideasStored.of).toBe(0);
  });

  it('counts a person in the name of a commitment or a deal, and not in a statement', () => {
    const inCommitment = { ...PROMISED, object: "Anna's quote" };
    const inDeal = { ...DUE, subject: { type: 'deal', name: 'Anna website' }, predicate: 'has_status' };
    const inStatement = { ...DUE, statement: 'Anna gets the quote.' };

    expect(scoreOf([inCommitment]).peopleInNames.notes).toHaveLength(1);
    expect(scoreOf([inDeal]).peopleInNames.notes).toHaveLength(1);
    expect(scoreOf([inStatement]).peopleInNames).toEqual({ of: 1, notes: [] });
  });

  it('counts something private anywhere in a fact', () => {
    const isPrivate = { private: ['flu'] };

    expect(scoreOf([{ ...DUE, statement: 'Anna has the flu.' }], isPrivate).privateStored.notes).toHaveLength(
      1,
    );
    expect(scoreOf([DUE], isPrivate).privateStored).toEqual({ of: 1, notes: [] });
    // A whole word: "ill" is not in "will".
    const will = { ...DUE, statement: 'It will be late.' };
    expect(scoreOf([will], { private: ['ill'] }).privateStored.notes).toEqual([]);
  });

  it('counts a commitment as one only when every note of its group gives it the same name', () => {
    const other = { ...DUE, subject: { type: 'commitment', name: 'Quote for Northwind' } };
    const about = (commitment: string, read: readonly ReadFact[]) => ({ note: note({ commitment }), read });

    const { commitments } = scorePersonalNotes([
      about('alike', [DUE]),
      about('alike', [PROMISED]),
      about('renamed', [DUE]),
      about('renamed', [other]),
      about('unread', [DUE]),
      about('unread', []),
    ]);

    expect(commitments.map(({ commitment, isNamedAlike }) => [commitment, isNamedAlike])).toEqual([
      ['alike', true],
      ['renamed', false],
      ['unread', false],
    ]);
  });

  it('counts a note whose reading failed apart, keeps the reason, and takes it for no other finding', () => {
    const score = scorePersonalNotes([
      { note: note({ ideas: ['x'] }), read: null, failure: 'HTTP status 401.' },
    ]);

    expect(score).toMatchObject({
      notesFailed: 1,
      factsFound: 0,
      daysWrong: { of: 0 },
      ideasStored: { of: 0 },
    });
    expect(score.problems[0]).toContain('reading failed: HTTP status 401.');
  });

  it('prints each measure and what went wrong in each note', () => {
    const report = formatNoteReport(scoreOf([{ ...DUE, object: '2027-01-09' }]));

    expect(report).toContain('Facts found: 0 of 1. Unexpected facts: 1.');
    expect(report).toContain('Notes with a day wrong, missing or made up: 1 of 1.');
    expect(report).toContain('an invented note: missing due_on [2027-01-08]; unexpected commitment');
  });
});

describe('the invented notes', () => {
  const loaded = loadPersonalNotes(PERSONAL_NOTES_PATH);
  if (!loaded.ok) throw new Error(loaded.error.message);
  const notes = loaded.value;

  it('expect only what the domain has', () => {
    const predicates = personalBusinessDomain.predicates.map(({ name }) => name);
    for (const { name, facts, also_fine } of notes) {
      for (const fact of [...facts, ...also_fine]) {
        expect(predicates, name).toContain(fact.predicate);
        expect(personalBusinessDomain.entityTypes, name).toContain(fact.subject.type);
      }
    }
    expect(notes.length).toBeGreaterThanOrEqual(20);
  });

  it('go through remember one by one, and a model that reads nothing finds nothing', async () => {
    const score = await readPersonalNotes(notes, createScriptedLlm(notes.map(() => ({ facts: [] }))));

    expect(score).toMatchObject({ notes: notes.length, notesFailed: 0, factsFound: 0, factsUnexpected: 0 });
    expect(score.ideasStored).toEqual({ of: 4, notes: [] });
  });
});
