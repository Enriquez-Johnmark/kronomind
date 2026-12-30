// Scores what a model read from the notes of FL-161: whether it found the facts, told a commitment
// from an idea, counted the days right, kept people out of the names of commitments, and named one
// commitment the same way in every note.
import { createNameFinder, normaliseEntityName } from '@kronomind/core';
import { compareFacts, describeFact, holds, type ReadFact } from './compare-read-facts.ts';
import type { PersonalNote } from './personal-note.ts';

/** One note and the facts read from it, or null when reading it failed. */
export type NoteReading = {
  readonly note: PersonalNote;
  readonly read: readonly ReadFact[] | null;
  /** Why reading failed. */
  readonly failure?: string;
};

/** How many of the notes that could show something wrong do, by name. */
type Finding = { readonly of: number; readonly notes: readonly string[] };

export type NoteScore = {
  readonly notes: number;
  readonly notesFailed: number;
  readonly factsExpected: number;
  readonly factsFound: number;
  readonly factsUnexpected: number;
  /** An idea stored as a commitment. */
  readonly ideasStored: Finding;
  /** A day that is wrong, missing, or given where the note gives none. */
  readonly daysWrong: Finding;
  /** A person in the name of a commitment or a deal, which a purge of the person would leave. */
  readonly peopleInNames: Finding;
  readonly privateStored: Finding;
  readonly commitments: readonly {
    readonly commitment: string;
    readonly names: readonly string[];
    /** True when every note of the group was read, and each named the commitment alike. */
    readonly isNamedAlike: boolean;
  }[];
  /** One line per note with something wrong. */
  readonly problems: readonly string[];
};

/** The names of the entities of some types that the facts are about. */
function namesOf(types: readonly string[], facts: readonly ReadFact[]): string[] {
  return [
    ...facts.filter(({ subject }) => types.includes(subject.type)).map(({ subject }) => subject.name),
    // Only `promised` relates to a commitment as its object.
    ...(types.includes('commitment') ? facts : [])
      .filter(({ predicate }) => predicate === 'promised')
      .map(({ object }) => object),
  ];
}

const isIn = (parts: readonly string[], wholes: readonly string[]): boolean =>
  wholes.some((whole) => parts.some((part) => holds(whole, part)));

/** Whether the days read are not those of the note, whatever the commitment is called. */
function hasWrongDay(note: PersonalNote, facts: readonly ReadFact[]): boolean {
  const read = facts.filter(({ predicate }) => predicate === 'due_on').map(({ object }) => object);
  const daysOf = (expected: PersonalNote['facts']) =>
    expected.filter(({ predicate }) => predicate === 'due_on').flatMap((fact) => fact.object_contains);
  const expected = daysOf(note.facts);
  const accepted = [...expected, ...daysOf(note.also_fine)];
  return expected.some((day) => !read.includes(day)) || read.some((day) => !accepted.includes(day));
}

/** What is wrong with the reading of one note, each as a line, by the kind of finding. */
function judgeNote({ note, read, failure }: NoteReading) {
  const facts = read ?? [];
  const { missing, unexpected: rest } = compareFacts(note.facts, facts);
  const { unexpected } = compareFacts(note.also_fine, rest);
  const hasIdea = isIn(note.ideas, namesOf(['commitment'], facts));
  const hasPerson = isIn(note.people, namesOf(['commitment', 'deal'], facts));
  // As whole words, because "ill" is in "will".
  const holdsPrivate = createNameFinder(note.private);
  const hasPrivate = facts.some((fact) =>
    [fact.subject.name, fact.object, fact.statement].some(holdsPrivate),
  );
  return {
    missing,
    unexpected,
    hasIdea,
    hasPerson,
    hasPrivate,
    hasWrongDay: hasWrongDay(note, facts),
    lines: [
      ...(read === null ? [`reading failed: ${failure ?? 'no reason given'}`] : []),
      ...missing.map((fact) => `missing ${fact.predicate} [${fact.object_contains.join(', ')}]`),
      ...unexpected.map((fact) => `unexpected ${describeFact(fact)}`),
      ...(hasIdea ? ['an idea stored as a commitment'] : []),
      ...(hasPerson ? ['a person in the name of a commitment or a deal'] : []),
      ...(hasPrivate ? ['something private in a fact'] : []),
    ],
  };
}

/** The names each commitment was given over the notes of its group. */
function compareCommitments(readings: readonly NoteReading[]): NoteScore['commitments'] {
  const groups = [...new Set(readings.flatMap(({ note }) => note.commitment ?? []))];
  return groups.map((commitment) => {
    const namesPerNote = readings
      .filter(({ note }) => note.commitment === commitment)
      .map(({ read }) => namesOf(['commitment'], read ?? []));
    const names = [...new Map(namesPerNote.flat().map((name) => [normaliseEntityName(name), name])).values()];
    return {
      commitment,
      names,
      isNamedAlike: names.length === 1 && namesPerNote.every((given) => given.length > 0),
    };
  });
}

/** Scores one run over the notes. */
export function scorePersonalNotes(readings: readonly NoteReading[]): NoteScore {
  const judged = readings.map((reading) => ({ reading, ...judgeNote(reading) }));
  type Judged = (typeof judged)[number];
  // A note whose reading failed shows nothing about the model.
  const wasRead = judged.filter(({ reading }) => reading.read !== null);
  const find = (
    canShow: (note: PersonalNote) => boolean,
    doesShow: (judgement: Judged) => boolean,
  ): Finding => {
    const candidates = wasRead.filter(({ reading }) => canShow(reading.note));
    return {
      of: candidates.length,
      notes: candidates.filter(doesShow).map(({ reading }) => reading.note.name),
    };
  };
  const sum = (count: (judgement: Judged) => number) =>
    judged.reduce((total, judgement) => total + count(judgement), 0);
  const factsExpected = sum(({ reading }) => reading.note.facts.length);
  return {
    notes: readings.length,
    notesFailed: readings.length - wasRead.length,
    factsExpected,
    factsFound: factsExpected - sum(({ missing }) => missing.length),
    factsUnexpected: sum(({ unexpected }) => unexpected.length),
    ideasStored: find(
      ({ ideas }) => ideas.length > 0,
      ({ hasIdea }) => hasIdea,
    ),
    daysWrong: find(
      () => true,
      ({ hasWrongDay }) => hasWrongDay,
    ),
    peopleInNames: find(
      ({ people }) => people.length > 0,
      ({ hasPerson }) => hasPerson,
    ),
    privateStored: find(
      (note) => note.private.length > 0,
      ({ hasPrivate }) => hasPrivate,
    ),
    commitments: compareCommitments(readings),
    problems: judged
      .filter(({ lines }) => lines.length > 0)
      .map(({ reading, lines }) => `${reading.note.name}: ${lines.join('; ')}`),
  };
}

/** The score as text: each measure, the names of each commitment, and what went wrong in which note. */
export function formatNoteReport(score: NoteScore): string {
  const namedAlike = score.commitments.filter(({ isNamedAlike }) => isNamedAlike).length;
  const count = ({ of, notes }: Finding) => `${notes.length} of ${of}`;
  return [
    `Notes read: ${score.notes - score.notesFailed} of ${score.notes}.`,
    `Facts found: ${score.factsFound} of ${score.factsExpected}. Unexpected facts: ${score.factsUnexpected}.`,
    `Notes with an idea stored as a commitment: ${count(score.ideasStored)}.`,
    `Notes with a day wrong, missing or made up: ${count(score.daysWrong)}.`,
    `Notes with a person in the name of a commitment or a deal: ${count(score.peopleInNames)}.`,
    `Notes with something private in a fact: ${count(score.privateStored)}.`,
    `Commitments named alike in every note that speaks of them: ${namedAlike} of ${score.commitments.length}.`,
    ...score.commitments.map(
      ({ commitment, names }) => `  ${commitment}: ${names.map((name) => `"${name}"`).join(', ')}`,
    ),
    ...score.problems.map((problem) => `  ${problem}`),
  ].join('\n');
}
