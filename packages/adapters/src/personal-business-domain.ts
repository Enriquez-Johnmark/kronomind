import type { Domain } from '@kronomind/core';

/**
 * The personal business domain (EPIC-21), shown on invented data only: the people, companies,
 * commitments and deals of one person, read from the notes they type. It is not ready for real
 * notes. A note about people can hold special categories of personal data, such as somebody's
 * health, which nothing here finds or refuses, and how well a real model reads a note is not
 * measured (Q-99).
 *
 * Facts are corrected at once; a merge of two entities waits for a person, because the domain itself
 * is `human_approval` (ADR 0046). Its entity types are kept apart, so a person and a company of one
 * name are never one entity.
 *
 * A commitment and a deal are named without a person, so that purging a person leaves them
 * (ADR 0049). The instructions ask for it; nothing checks that the model obeys.
 */
export const personalBusinessDomain: Domain = {
  name: 'personal_business',
  entityTypes: ['person', 'company', 'commitment', 'deal'],
  keepsEntityTypesApart: true,
  predicates: [
    {
      name: 'works_at',
      description: 'A person works at a company, for example "Anna Reyes" works_at "Northwind Bakery".',
      cardinality: 'single',
      correctionPolicy: 'automatic',
    },
    {
      name: 'promised',
      description:
        'A person or a company made a commitment, for example "Me" promised "Northwind website quote".',
      cardinality: 'multi',
      correctionPolicy: 'automatic',
    },
    {
      name: 'promised_to',
      description:
        'A commitment was made to a person or a company, for example "Northwind website quote" promised_to "Anna Reyes".',
      cardinality: 'multi',
      correctionPolicy: 'automatic',
    },
    {
      name: 'due_on',
      description: 'The last day on which a commitment is on time.',
      cardinality: 'single',
      correctionPolicy: 'automatic',
      valueRule: { kind: 'calendar_date' },
    },
    {
      name: 'has_status',
      description:
        'The state of a commitment (open, done or cancelled) or of a deal (open, won or lost). With none it is open.',
      cardinality: 'single',
      correctionPolicy: 'automatic',
      valueRule: { kind: 'one_of', values: ['open', 'done', 'cancelled', 'won', 'lost'] },
    },
    {
      name: 'deal_with',
      description:
        'A deal is with a company or a person, for example "Northwind website" deal_with "Northwind Bakery".',
      cardinality: 'multi',
      correctionPolicy: 'automatic',
    },
  ],
  dueList: {
    entityType: 'commitment',
    datePredicate: 'due_on',
    statePredicate: 'has_status',
    finishedStates: ['done', 'cancelled'],
  },
  extractionInstructions: [
    'The notes are invented. Extract only what the note states about people, companies, commitments and deals.',
    'The writer of the note is the person "Me": use that name for "I", "me" and "my".',
    'Name a person by the fullest name in the note. If the note gives only a first name, use it alone, and never complete a name by guessing. If the note tells one person from another of the same name by their company, add the company in brackets, as in "Anna Reyes (Northwind)".',
    'A commitment is something a person said they will do, such as "I will send", "she promised to" or "we agreed that I". An idea, a wish or a possibility, such as "I might", "we could" or "I should think about", is not a commitment: extract nothing about it.',
    'Name a commitment by its thing and its company, as in "Northwind website quote", and a deal in the same way. Never put the name of a person in the name of a commitment or a deal, and use the same name whenever a note speaks of the same one.',
    'For a commitment give who promised it, to whom if the note says so, and due_on if the note gives a day. "By Friday" is that Friday, and "by the end of the month" is the last day of the month. "Soon", "next week" and "when I have time" give no day: leave due_on out. Give has_status only when the note says that something is done, dropped, won, lost or open again.',
    'In a statement, name no person who is neither the subject nor the object of the fact.',
    'Give valid_from from a date the note gives for the change itself. If the note reports a change with no date, such as a day that has moved or a commitment that is done, give the day of the note. Otherwise leave it out.',
  ].join(' '),
  correctionPolicy: 'human_approval',
};
