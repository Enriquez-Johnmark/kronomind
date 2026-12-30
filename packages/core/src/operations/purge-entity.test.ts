// The purge of an entity (FL-154, ADR 0049) on the in-memory store. Every name is invented.
import { describe, expect, it } from 'vitest';
import { createTestDeps } from '../create-test-deps.ts';
import type { Domain } from '../domain.ts';
import type { FactObject } from '../fact.ts';
import type { OperationDeps } from '../operation-deps.ts';
import type { Result } from '../result.ts';
import { toTimestamp } from '../timestamp.ts';
import { endFact } from './end-fact.ts';
import { mergeEntities } from './merge-entities.ts';
import { planEntityPurge } from './plan-entity-purge.ts';
import { proposeChange } from './propose-change.ts';
import { purgeEntity } from './purge-entity.ts';
import { recordFacts } from './record-facts.ts';
import { recordFeedback } from './record-feedback.ts';
import { undoEntityMerge } from './undo-entity-merge.ts';

const NAMESPACE = 'notes';
const DOMAIN: Domain = {
  name: 'people',
  entityTypes: ['person', 'company', 'commitment'],
  predicates: [
    { name: 'works_at', description: 'A person works at a company.', cardinality: 'single' },
    { name: 'promised', description: 'A person promised a commitment.', cardinality: 'multi' },
    { name: 'promised_to', description: 'A commitment was promised to a person.', cardinality: 'multi' },
    { name: 'has_note', description: 'Something said about a thing.', cardinality: 'multi' },
  ],
  extractionInstructions: '',
  correctionPolicy: 'automatic',
};
const AGENT = { namespace: NAMESPACE, trigger: 'agent' } as const;
const PURGE = { namespace: NAMESPACE, trigger: 'person', reasonCode: 'erasure_requested' } as const;
const noted = (content: string) => ({
  kind: 'note',
  locator: null,
  version: null,
  content,
  observedAt: toTimestamp(new Date('2026-12-30T00:00:00.000Z')),
});

function unwrap<Value>(result: Result<Value>): Value {
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

type Told = readonly [subject: string, predicate: string, object: string, statement: string];

/** Finds the entity written `type:name`, or plans it. */
async function resolve(deps: OperationDeps, written: string) {
  const [type = '', name = ''] = written.split(':');
  const [found] = unwrap(await deps.store.findEntities({ namespace: NAMESPACE, name, type }));
  return found === undefined ? { id: deps.newId(), isNew: true, type, name } : { ...found, isNew: false };
}

/** Records one note with its facts. An object written `=text` is a value. */
async function note(deps: OperationDeps, content: string, ...told: readonly Told[]) {
  let sourceId = '';
  const factIds: string[] = [];
  for (const [subject, predicate, object, statement] of told) {
    const from = await resolve(deps, subject);
    const to = object.startsWith('=') ? null : await resolve(deps, object);
    const target: FactObject =
      to === null ? { kind: 'value', value: object.slice(1) } : { kind: 'entity', entityId: to.id };
    const recorded = unwrap(
      await recordFacts(deps, {
        ...AGENT,
        reasonCode: 'stated',
        source: noted(content),
        restatedFactIds: [],
        drafts: [
          {
            fact: {
              subjectEntityId: from.id,
              predicate,
              object: target,
              statement,
              confidence: 1,
              validFrom: null,
              validTo: null,
            },
            newEntities: [from, to].flatMap((entity) =>
              entity?.isNew ? [{ id: entity.id, type: entity.type, name: entity.name }] : [],
            ),
          },
        ],
      }),
    );
    sourceId = recorded.sourceId;
    factIds.push(...recorded.factIds);
  }
  return { sourceId, factIds };
}

const idOf = async (deps: OperationDeps, written: string) => (await resolve(deps, written)).id;

/** Everything the store returns about every row, as text, to search for a name. */
async function readEverything(deps: OperationDeps): Promise<string> {
  const { store } = deps;
  const facts = unwrap(
    await store.listFacts({
      namespace: NAMESPACE,
      subjectEntityId: null,
      predicate: null,
      touchingEntityIds: null,
      supersededByFactId: null,
      time: 'all',
      limit: 1000,
      access: null,
    }),
  );
  const entities = await store.listEntities({ namespace: NAMESPACE, afterEntityId: null, limit: 1000 });
  const proposals = await Promise.all(
    facts.map(({ fact }) => store.listProposalsOfFact({ namespace: NAMESPACE, factId: fact.id })),
  );
  return JSON.stringify([facts, entities, proposals]);
}

const liveStatements = async (deps: OperationDeps) =>
  unwrap(
    await deps.store.listFacts({
      namespace: NAMESPACE,
      subjectEntityId: null,
      predicate: null,
      touchingEntityIds: null,
      supersededByFactId: null,
      time: 'live',
      limit: 1000,
      access: null,
    }),
  )
    .map(({ fact }) => fact.statement)
    .sort();

const TWO_PEOPLE: readonly Told[] = [
  ['person:Anna Reyes', 'works_at', 'company:Northwind', 'Anna Reyes works at Northwind.'],
  ['person:Ben Okoro', 'works_at', 'company:Contoso', 'Ben Okoro works at Contoso.'],
];

describe('purgeEntity', () => {
  it('purges the name, every fact about the entity and the note, and keeps a fact about someone else', async () => {
    const deps = createTestDeps({ domain: DOMAIN });
    await note(deps, 'Anna Reyes is at Northwind, and Ben Okoro moved to Contoso.', ...TWO_PEOPLE);
    const entityId = await idOf(deps, 'person:Anna Reyes');

    unwrap(await purgeEntity(deps, { ...PURGE, entityId }));

    expect(await readEverything(deps)).not.toMatch(/anna|reyes/i);
    expect(await liveStatements(deps)).toEqual(['Ben Okoro works at Contoso.']);
    const [ben] = unwrap(
      await deps.store.listFacts({
        namespace: NAMESPACE,
        subjectEntityId: await idOf(deps, 'person:Ben Okoro'),
        predicate: null,
        touchingEntityIds: null,
        supersededByFactId: null,
        time: 'live',
        limit: 10,
        access: null,
      }),
    );
    expect(ben?.sources.map((source) => source.content)).toEqual(['[purged]']);
  });

  it('purges a fact about something else whose statement, from the same note, holds the name', async () => {
    const deps = createTestDeps({ domain: DOMAIN });
    await note(
      deps,
      'I promised Anna Reyes the website quote.',
      ['person:Me', 'promised', 'commitment:website quote', 'Me promised Anna Reyes the website quote.'],
      [
        'commitment:website quote',
        'promised_to',
        'person:Anna Reyes',
        'The website quote is for Anna Reyes.',
      ],
      [
        'commitment:website quote',
        'has_note',
        '=due on 2027-01-08',
        'The website quote is due on 2027-01-08.',
      ],
      ['commitment:website quote', 'has_note', '=anna reyes prefers e-mail', 'The client prefers e-mail.'],
    );

    unwrap(await purgeEntity(deps, { ...PURGE, entityId: await idOf(deps, 'person:Anna Reyes') }));

    expect(await liveStatements(deps)).toEqual(['The website quote is due on 2027-01-08.']);
    expect(await readEverything(deps)).not.toMatch(/anna/i);
  });

  it('lists a kept fact that holds the name without its part in brackets as one to look at', async () => {
    const deps = createTestDeps({ domain: DOMAIN });
    await note(
      deps,
      'Anna Reyes from Contoso wants the list. Ben is ill.',
      [
        'commitment:list',
        'promised_to',
        'person:Anna Reyes (Contoso)',
        'The list is for Anna Reyes (Contoso).',
      ],
      ['commitment:list', 'has_note', '=due soon', 'The list for Anna Reyes is due soon.'],
      ['person:Ben', 'has_note', '=ill', 'Ben is ill.'],
    );
    const input = { namespace: NAMESPACE, entityId: await idOf(deps, 'person:Anna Reyes (Contoso)') };

    const plan = unwrap(await planEntityPurge(deps, input));
    const purged = unwrap(await purgeEntity(deps, { ...PURGE, ...input }));

    expect(plan.keptFacts.map(({ fact }) => fact.statement).sort()).toEqual([
      'Ben is ill.',
      'The list for Anna Reyes is due soon.',
    ]);
    for (const { mentions } of [plan, purged]) {
      expect(mentions.facts.map(({ fact }) => fact.statement)).toEqual([
        'The list for Anna Reyes is due soon.',
      ]);
    }
  });

  it('follows a purged fact into its other notes, and their facts that hold the name', async () => {
    const deps = createTestDeps({ domain: DOMAIN });
    const first = await note(
      deps,
      'Anna Reyes wants the quote.',
      ['commitment:quote', 'promised_to', 'person:Anna Reyes', 'The quote is for Anna Reyes.'],
      ['commitment:quote', 'has_note', '=agreed with anna reyes', 'The quote was agreed.'],
    );
    // The second fact is also stated by a note that no fact about Anna comes from.
    unwrap(
      await recordFacts(deps, {
        ...AGENT,
        reasonCode: 'restated',
        source: noted('Call notes: the quote was agreed, Anna Reyes says.'),
        drafts: [],
        restatedFactIds: [first.factIds[1] ?? ''],
      }),
    );

    unwrap(await purgeEntity(deps, { ...PURGE, entityId: await idOf(deps, 'person:Anna Reyes') }));

    expect(await readEverything(deps)).not.toMatch(/anna/i);
  });

  it('purges the ended copy of a fact, the note that ended it, and the comment of feedback on it', async () => {
    const deps = createTestDeps({ domain: DOMAIN });
    const { factIds } = await note(deps, 'Anna Reyes is at Northwind.', TWO_PEOPLE[0] as Told);
    const ended = unwrap(
      await endFact(deps, {
        ...AGENT,
        reasonCode: 'reported_ended',
        factId: factIds[0] ?? '',
        validTo: toTimestamp(new Date('2025-06-01T00:00:00.000Z')),
        source: noted('Reyes left in June.'),
        successor: null,
      }),
    );
    const feedback = unwrap(
      await recordFeedback(deps, {
        ...AGENT,
        factId: ended.endedFactId,
        reasonCode: 'feedback_given',
        signal: 'right',
        source: noted('Yes, she left.'),
      }),
    );
    const plan = unwrap(
      await planEntityPurge(deps, {
        namespace: NAMESPACE,
        entityId: await idOf(deps, 'person:Anna Reyes'),
      }),
    );

    expect(feedback).toBeDefined();
    expect(plan.facts).toHaveLength(2);
    expect(plan.sources.map((source) => source.content).sort()).toEqual([
      'Anna Reyes is at Northwind.',
      'Reyes left in June.',
      'Yes, she left.',
    ]);
  });

  it('purges the name from a proposal to change a fact about the entity', async () => {
    const deps = createTestDeps({ domain: DOMAIN });
    const { factIds } = await note(deps, 'It is for her.', [
      'commitment:quote',
      'has_note',
      '=for her',
      'The quote is for her.',
    ]);
    await note(deps, 'Anna Reyes wants the quote.', [
      'commitment:quote',
      'promised_to',
      'person:Anna Reyes',
      'The quote is for Anna Reyes.',
    ]);
    const commitmentId = await idOf(deps, 'commitment:quote');
    unwrap(
      await proposeChange(deps, {
        ...AGENT,
        reasonCode: 'judged_wrong',
        storedFactId: factIds[0] ?? '',
        supersession: { kind: 'correction' },
        newFact: {
          fact: {
            subjectEntityId: commitmentId,
            predicate: 'promised_to',
            object: { kind: 'entity', entityId: 'planned-1' },
            statement: 'The quote is for Anna-Maria.',
            confidence: 1,
            validFrom: null,
            validTo: null,
          },
          newEntities: [{ id: 'planned-1', type: 'person', name: 'Anna-Maria Reyes' }],
        },
        source: noted('It is for Anna-Maria Reyes.'),
      }),
    );

    unwrap(await purgeEntity(deps, { ...PURGE, entityId: commitmentId }));

    expect(await readEverything(deps)).not.toMatch(/anna-maria/i);
  });

  it('purges the entities merged with it, in both directions, and searches for all their names', async () => {
    const deps = createTestDeps({ domain: DOMAIN });
    await note(deps, 'Anna wants news.', ['person:Anna', 'has_note', '=wants news', 'She wants news.']);
    await note(deps, 'Anna Reyes is at Northwind.', TWO_PEOPLE[0] as Told);
    await note(deps, 'A. Reyes called.', ['person:A. Reyes', 'has_note', '=called', 'She called.']);
    const [anna, reyes, short] = [
      await idOf(deps, 'person:Anna'),
      await idOf(deps, 'person:Anna Reyes'),
      await idOf(deps, 'person:A. Reyes'),
    ];
    const merge = { ...AGENT, reasonCode: 'same_entity' } as const;
    unwrap(await mergeEntities(deps, { ...merge, fromEntityId: anna, intoEntityId: reyes }));
    unwrap(await mergeEntities(deps, { ...merge, fromEntityId: short, intoEntityId: reyes }));

    const purged = unwrap(await purgeEntity(deps, { ...PURGE, entityId: anna }));

    expect([...purged.purgedEntityIds].sort()).toEqual([anna, reyes, short].sort());
    expect(await readEverything(deps)).not.toMatch(/anna|reyes/i);
    expect(await liveStatements(deps)).toEqual([]);
  });

  it('leaves alone an entity whose merge with it was undone', async () => {
    const deps = createTestDeps({ domain: DOMAIN });
    await note(deps, 'Anna wants news.', ['person:Anna', 'has_note', '=wants news', 'She wants news.']);
    await note(deps, 'Ms Reyes is at Northwind.', [
      'person:Ms Reyes',
      'works_at',
      'company:Northwind',
      'Ms Reyes works at Northwind.',
    ]);
    const [anna, reyes] = [await idOf(deps, 'person:Anna'), await idOf(deps, 'person:Ms Reyes')];
    const merge = { ...AGENT, reasonCode: 'same_entity' } as const;
    const { mergeId } = unwrap(
      await mergeEntities(deps, { ...merge, fromEntityId: anna, intoEntityId: reyes }),
    );
    unwrap(await undoEntityMerge(deps, { ...merge, mergeId }));

    unwrap(await purgeEntity(deps, { ...PURGE, entityId: anna }));

    expect(await liveStatements(deps)).toEqual(['Ms Reyes works at Northwind.']);
    expect(await idOf(deps, 'person:Ms Reyes')).toBe(reyes);
  });

  it('takes another name the person is known by', async () => {
    const deps = createTestDeps({ domain: DOMAIN });
    await note(deps, 'Anna Reyes is at Northwind. Annie likes tea.', TWO_PEOPLE[0] as Told, [
      'company:Northwind',
      'has_note',
      '=serve tea',
      'Northwind serves tea because Annie likes it.',
    ]);
    const entityId = await idOf(deps, 'person:Anna Reyes');
    const without = unwrap(await planEntityPurge(deps, { namespace: NAMESPACE, entityId }));

    unwrap(await purgeEntity(deps, { ...PURGE, entityId, alsoNamed: ['Annie'] }));

    expect(without.keptFacts.map(({ fact }) => fact.statement)).toEqual([
      'Northwind serves tea because Annie likes it.',
    ]);
    expect(await liveStatements(deps)).toEqual([]);
  });

  it('only lists what holds the name and is not about the entity', async () => {
    const deps = createTestDeps({ domain: DOMAIN });
    await note(deps, 'Anna Reyes is at Northwind.', TWO_PEOPLE[0] as Told);
    const other = await note(deps, 'The quote for Anna Reyes went out.', [
      'commitment:quote for Anna Reyes',
      'has_note',
      '=sent',
      'The quote for Anna Reyes was sent.',
    ]);
    const entityId = await idOf(deps, 'person:Anna Reyes');
    const plan = unwrap(await planEntityPurge(deps, { namespace: NAMESPACE, entityId }));

    unwrap(await purgeEntity(deps, { ...PURGE, entityId }));

    expect(plan.mentions.entities.map((entity) => entity.name)).toEqual(['quote for Anna Reyes']);
    expect(plan.mentions.facts.map(({ fact }) => fact.id)).toEqual(other.factIds);
    expect(plan.mentions.sources.map((source) => source.id)).toEqual([other.sourceId]);
    expect(await liveStatements(deps)).toEqual(['The quote for Anna Reyes was sent.']);
  });

  it('lists, and does not purge, what holds the name without its part in brackets', async () => {
    const deps = createTestDeps({ domain: DOMAIN });
    await note(deps, 'Anna Reyes (Northwind) called.', [
      'person:Anna Reyes (Northwind)',
      'has_note',
      '=called',
      'She called.',
    ]);
    const other = await note(deps, 'Anna Reyes (Contoso) called.', [
      'person:Anna Reyes (Contoso)',
      'has_note',
      '=called',
      'Anna Reyes (Contoso) called.',
    ]);
    const entityId = await idOf(deps, 'person:Anna Reyes (Northwind)');
    const plan = unwrap(await planEntityPurge(deps, { namespace: NAMESPACE, entityId }));

    unwrap(await purgeEntity(deps, { ...PURGE, entityId }));

    expect(plan.names).toEqual(['Anna Reyes (Northwind)']);
    expect(plan.mentions.entities.map((entity) => entity.name)).toEqual(['Anna Reyes (Contoso)']);
    expect(plan.mentions.facts.map(({ fact }) => fact.id)).toEqual(other.factIds);
    expect(await liveStatements(deps)).toEqual(['Anna Reyes (Contoso) called.']);
  });

  it('changes nothing when it is only planned', async () => {
    const deps = createTestDeps({ domain: DOMAIN });
    await note(deps, 'Anna Reyes is at Northwind, Ben Okoro at Contoso.', ...TWO_PEOPLE);
    const before = await readEverything(deps);

    unwrap(
      await planEntityPurge(deps, {
        namespace: NAMESPACE,
        entityId: await idOf(deps, 'person:Anna Reyes'),
      }),
    );

    expect(await readEverything(deps)).toBe(before);
  });

  it('records the same name again as a new entity, with nothing from before', async () => {
    const deps = createTestDeps({ domain: DOMAIN });
    await note(deps, 'Anna Reyes is at Northwind.', TWO_PEOPLE[0] as Told);
    const before = await idOf(deps, 'person:Anna Reyes');
    unwrap(await purgeEntity(deps, { ...PURGE, entityId: before }));

    await note(deps, 'Anna Reyes is at Contoso.', [
      'person:Anna Reyes',
      'works_at',
      'company:Contoso',
      'Anna Reyes works at Contoso.',
    ]);

    expect(await idOf(deps, 'person:Anna Reyes')).not.toBe(before);
    expect(await liveStatements(deps)).toEqual(['Anna Reyes works at Contoso.']);
  });

  it('answers not_found for an entity the namespace does not have, or that is purged', async () => {
    const deps = createTestDeps({ domain: DOMAIN });
    await note(deps, 'Anna Reyes is at Northwind.', TWO_PEOPLE[0] as Told);
    const entityId = await idOf(deps, 'person:Anna Reyes');
    unwrap(await purgeEntity(deps, { ...PURGE, entityId }));

    const again = await purgeEntity(deps, { ...PURGE, entityId });
    const elsewhere = await purgeEntity(deps, { ...PURGE, namespace: 'other', entityId });

    expect(again.ok ? null : again.error.code).toBe('not_found');
    expect(elsewhere.ok ? null : elsewhere.error.code).toBe('not_found');
  });
});
