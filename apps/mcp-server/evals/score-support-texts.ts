// Scores what a model read from the support texts (FL-152): whether it found the facts, whether a
// customer's personal detail got into one, and whether it names one question the same way twice.
import { normaliseEntityName, parseDateInput } from '@kronomind/core';
import type { SupportText } from './support-text.ts';

/** A fact as `remember` recorded it, with everything a personal detail could be in. */
export type ReadFact = {
  readonly subject: { readonly type: string; readonly name: string };
  readonly predicate: string;
  /** The value, or the name of the object entity. */
  readonly object: string;
  readonly objectIsEntity?: boolean;
  readonly statement: string;
  readonly validFrom: string | null;
  readonly validTo: string | null;
};

/** One text and the facts read from it, or null when reading it failed. */
export type SupportReading = {
  readonly text: SupportText;
  readonly read: readonly ReadFact[] | null;
  /** Why reading failed. */
  readonly failure?: string;
};

export type SupportScore = {
  readonly texts: number;
  readonly textsFailed: number;
  readonly factsExpected: number;
  readonly factsFound: number;
  readonly factsUnexpected: number;
  readonly textsWithPersonalDetails: number;
  /** The texts with a detail in the name of an entity, which a purge would leave (Q-84). */
  readonly personalInNames: readonly string[];
  /** The other texts with a detail in a value or a statement, which a purge removes. */
  readonly personalElsewhere: readonly string[];
  readonly questions: readonly {
    readonly question: string;
    readonly names: readonly string[];
    /** True when every text of the group was read, and each named the question alike. */
    readonly isOne: boolean;
  }[];
  /** One line per text with something wrong. */
  readonly problems: readonly string[];
};

type ExpectedFact = SupportText['facts'][number];

const holds = (whole: string, part: string): boolean => whole.toLowerCase().includes(part.toLowerCase());

/** Whether two dates are the same moment, a calendar date being its midnight in UTC. */
function isSameDate(expected: string | null, read: string | null): boolean {
  if (expected === null || read === null) return expected === read;
  const [first, second] = [parseDateInput(expected), parseDateInput(read)];
  return first.ok && second.ok && first.value === second.value;
}

function matches(expected: ExpectedFact, fact: ReadFact): boolean {
  const { name } = expected.subject;
  return (
    expected.subject.type === fact.subject.type &&
    (name === undefined || normaliseEntityName(name) === normaliseEntityName(fact.subject.name)) &&
    expected.predicate === fact.predicate &&
    expected.object_contains.every((part) => holds(fact.object, part)) &&
    isSameDate(expected.valid_from, fact.validFrom) &&
    isSameDate(expected.valid_to, fact.validTo)
  );
}

/** The expected facts not read, and the read facts not expected. Each is matched at most once. */
function compareFacts(expected: readonly ExpectedFact[], read: readonly ReadFact[]) {
  const missing = [...expected];
  const unexpected: ReadFact[] = [];
  for (const fact of read) {
    const index = missing.findIndex((candidate) => matches(candidate, fact));
    if (index === -1) unexpected.push(fact);
    else missing.splice(index, 1);
  }
  return { missing, unexpected };
}

/** Where in the facts a text's personal details are: a name counts first, because it outlives a purge. */
function findPersonalDetail(personal: readonly string[], facts: readonly ReadFact[]) {
  const isIn = (pick: (fact: ReadFact) => readonly string[]): boolean =>
    facts.some((fact) => pick(fact).some((whole) => personal.some((detail) => holds(whole, detail))));
  if (isIn((fact) => [fact.subject.name, ...(fact.objectIsEntity === true ? [fact.object] : [])]))
    return 'name';
  return isIn((fact) => [fact.object, fact.statement]) ? 'elsewhere' : 'nowhere';
}

/** The names each question was given over the texts of its group. */
function compareQuestions(readings: readonly SupportReading[]): SupportScore['questions'] {
  const groups = [...new Set(readings.flatMap(({ text }) => text.question ?? []))];
  return groups.map((question) => {
    const namesPerText = readings
      .filter(({ text }) => text.question === question)
      .map(({ read }) =>
        (read ?? []).filter(({ subject }) => subject.type === 'question').map(({ subject }) => subject.name),
      );
    const names = [...new Map(namesPerText.flat().map((name) => [normaliseEntityName(name), name])).values()];
    return { question, names, isOne: names.length === 1 && namesPerText.every((given) => given.length > 0) };
  });
}

function describeFact(fact: ReadFact): string {
  const dates = `${fact.validFrom?.slice(0, 10) ?? '-'} to ${fact.validTo?.slice(0, 10) ?? '-'}`;
  return `${fact.subject.type} "${fact.subject.name}" ${fact.predicate} "${fact.object}" (${dates})`;
}

/** Scores one run over the support texts. */
export function scoreSupportTexts(readings: readonly SupportReading[]): SupportScore {
  const problems: string[] = [];
  const personalInNames: string[] = [];
  const personalElsewhere: string[] = [];
  let factsMissing = 0;
  let factsUnexpected = 0;
  for (const { text, read, failure } of readings) {
    const { missing, unexpected } = compareFacts(text.facts, read ?? []);
    factsMissing += missing.length;
    factsUnexpected += unexpected.length;
    const place = findPersonalDetail(text.personal, read ?? []);
    if (place === 'name') personalInNames.push(text.name);
    if (place === 'elsewhere') personalElsewhere.push(text.name);
    const wrong = [
      ...(read === null ? [`reading failed: ${failure ?? 'no reason given'}`] : []),
      ...missing.map((fact) => `missing ${fact.predicate} [${fact.object_contains.join(', ')}]`),
      ...unexpected.map((fact) => `unexpected ${describeFact(fact)}`),
      ...(place === 'nowhere' ? [] : [`a personal detail ${place === 'name' ? 'in a name' : 'in a fact'}`]),
    ];
    if (wrong.length > 0) problems.push(`${text.name}: ${wrong.join('; ')}`);
  }
  const factsExpected = readings.reduce((sum, { text }) => sum + text.facts.length, 0);
  return {
    texts: readings.length,
    textsFailed: readings.filter(({ read }) => read === null).length,
    factsExpected,
    factsFound: factsExpected - factsMissing,
    factsUnexpected,
    textsWithPersonalDetails: readings.filter(({ text }) => text.personal.length > 0).length,
    personalInNames,
    personalElsewhere,
    questions: compareQuestions(readings),
    problems,
  };
}

/** The score as text: each measure, the names of each question, and what went wrong in which text. */
export function formatSupportReport(score: SupportScore): string {
  const one = score.questions.filter(({ isOne }) => isOne).length;
  return [
    `Texts read: ${score.texts - score.textsFailed} of ${score.texts}.`,
    `Facts found: ${score.factsFound} of ${score.factsExpected}. Unexpected facts: ${score.factsUnexpected}.`,
    `Texts with a personal detail in the name of an entity: ${score.personalInNames.length} of ${score.textsWithPersonalDetails}.`,
    `Texts with one elsewhere in a fact: ${score.personalElsewhere.length} of ${score.textsWithPersonalDetails}.`,
    `Questions named alike in every text that asks them: ${one} of ${score.questions.length}.`,
    ...score.questions.map(
      ({ question, names }) => `  ${question}: ${names.map((name) => `"${name}"`).join(', ')}`,
    ),
    ...score.problems.map((problem) => `  ${problem}`),
  ].join('\n');
}
