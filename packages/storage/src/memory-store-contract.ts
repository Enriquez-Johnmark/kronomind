// What every MemoryStore must do. The same cases run against the in-memory store of
// @kronomind/core and against each storage adapter, so that they cannot drift apart.
// The suite calls only MemoryStore methods and builds every change set by hand, except the
// purge cases, which run purgeContent of core: what they test is what it leaves readable.
import type {
  Annotation,
  Caller,
  CallerToken,
  AuditEntry,
  Change,
  ChangeSet,
  Entity,
  EntityMergeProposal,
  Fact,
  FactVerification,
  FactWithSources,
  Feedback,
  MemoryStore,
  ProposedChange,
  ReadRecord,
  Source,
  TimeFilter,
  Timestamp,
} from '@kronomind/core';
import { parseDateInput, purgeContent, purgeEntity } from '@kronomind/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

/** The groups of the suite. An adapter under construction turns them on one by one. */
export const CONTRACT_GROUPS = [
  'time, reads, commit and refusals',
  'single-value rule and namespaces',
  'keyword lane',
  'vector lane',
] as const;
export type ContractGroup = (typeof CONTRACT_GROUPS)[number];

export type ContractOptions = {
  /** The groups to run. Defaults to all. An adapter is complete only when it runs all four. */
  readonly groups?: readonly ContractGroup[];
  /**
   * Opens two stores on one database file. Only an adapter that keeps a file can give it;
   * the case that needs it is registered only when it is given.
   */
  readonly openTwoStoresOnOneFile?: () => Promise<readonly [MemoryStore, MemoryStore]>;
};

export const NAMESPACE = 'repo:example';
export const DATABASE = 'uses_database_version';
export const NODE = 'ci_node_version';

/** A calendar date or a full timestamp, as a timestamp. Throws on anything else: the suite's dates are fixed. */
export function at(text: string): Timestamp {
  const parsed = parseDateInput(text);
  if (!parsed.ok) throw new Error(parsed.error.message);
  return parsed.value;
}

export const NOW = at('2026-11-13');

/**
 * Passes a deliberately malformed value where the types would refuse it. The suite uses it
 * only to check that a store rejects what a caller without types could send.
 */
function malformed<T>(value: unknown): T {
  return value as T;
}

export function entity(id: string, name: string, type = 'repository', namespace = NAMESPACE): Entity {
  return { id, namespace, type, name, createdAt: at('2026-01-10') };
}

export function source(id: string, day: string, content: string, namespace = NAMESPACE): Source {
  return {
    id,
    namespace,
    kind: 'agent_note',
    locator: null,
    version: null,
    content,
    contentHash: null,
    purgedAt: null,
    accessLabel: null,
    observedAt: at(day),
    createdAt: at(day),
  };
}

export function fact(id: string, predicate: string, value: string, fields: Partial<Fact> = {}): Fact {
  return {
    id,
    namespace: NAMESPACE,
    subjectEntityId: 'e-repo',
    predicate,
    object: { kind: 'value', value },
    statement: `The example repository: ${predicate} is ${value}`,
    confidence: 1,
    validFrom: null,
    validTo: null,
    createdAt: at('2026-01-10'),
    invalidatedAt: null,
    purgedAt: null,
    supersededByFactId: null,
    ...fields,
  };
}

export function recordFact(
  recorded: Fact,
  options: {
    readonly sourceIds?: readonly [string, ...string[]];
    readonly embedding?: Float32Array | { readonly copyFromFactId: string };
    readonly singleValued?: boolean;
  } = {},
): Change {
  return {
    kind: 'record_fact',
    fact: recorded,
    sourceIds: options.sourceIds ?? ['s-1'],
    embedding: options.embedding ?? new Float32Array([1, 0, 0, 0]),
    singleValued: options.singleValued ?? true,
  };
}

export function changeSet(
  operationId: string,
  day: string,
  changes: readonly Change[],
  fields: Partial<ChangeSet> = {},
): ChangeSet {
  return {
    namespace: NAMESPACE,
    operationId,
    operation: 'remember',
    trigger: 'agent',
    callerId: null,
    reasonCode: 'stated',
    explainedBySourceId: null,
    occurredAt: at(day),
    changes,
    ...fields,
  };
}

/** Where a copy of the fixture is written: its namespace, and a prefix for every identifier in it. */
export type FixturePlace = { readonly namespace: string; readonly prefix: string };

const EXAMPLE_PLACE: FixturePlace = { namespace: NAMESPACE, prefix: '' };

/** The changes of the succession commit of the fixture, in the order the change set lists them. */
function successionChanges({ namespace, prefix }: FixturePlace): readonly Change[] {
  const id = (name: string): string => `${prefix}${name}`;
  return [
    {
      kind: 'record_source',
      source: source(id('s-2'), '2026-04-02', 'We upgraded to PostgreSQL 16 on 15 March.', namespace),
    },
    recordFact(
      fact(id('pg14-ended'), DATABASE, 'PostgreSQL 14', {
        namespace,
        subjectEntityId: id('e-repo'),
        validFrom: at('2025-06-01'),
        validTo: at('2026-03-15'),
        createdAt: at('2026-04-02'),
      }),
      { sourceIds: [id('s-1'), id('s-2')], embedding: { copyFromFactId: id('pg14') } },
    ),
    { kind: 'invalidate_fact', factId: id('pg14'), supersededByFactId: id('pg14-ended') },
    recordFact(
      fact(id('pg16'), DATABASE, 'PostgreSQL 16', {
        namespace,
        subjectEntityId: id('e-repo'),
        validFrom: at('2026-03-15'),
        createdAt: at('2026-04-02'),
      }),
      { sourceIds: [id('s-2')], embedding: new Float32Array([0.9, 0.1, 0, 0]) },
    ),
  ];
}

const SUCCESSION_CHANGES = successionChanges(EXAMPLE_PLACE);

/** The first commit of the fixture: the repository, a source, and the two facts first believed. */
function firstCommit({ namespace, prefix }: FixturePlace): ChangeSet {
  const id = (name: string): string => `${prefix}${name}`;
  return changeSet(
    id('op-1'),
    '2026-01-10',
    [
      { kind: 'create_entity', entity: entity(id('e-repo'), 'example', 'repository', namespace) },
      {
        kind: 'record_source',
        source: source(id('s-1'), '2026-01-10', 'We run PostgreSQL 14. CI runs on Node 20.', namespace),
      },
      recordFact(
        fact(id('pg14'), DATABASE, 'PostgreSQL 14', {
          namespace,
          subjectEntityId: id('e-repo'),
          validFrom: at('2025-06-01'),
        }),
        {
          sourceIds: [id('s-1')],
        },
      ),
      recordFact(fact(id('node20'), NODE, 'Node 20', { namespace, subjectEntityId: id('e-repo') }), {
        sourceIds: [id('s-1')],
        embedding: new Float32Array([0, 1, 0, 0]),
      }),
    ],
    { namespace, explainedBySourceId: id('s-1') },
  );
}

/**
 * Writes the timeline every case starts from, with three commits:
 *   2026-01-10  remember:   the repository uses PostgreSQL 14 (since 2025-06-01); CI runs on Node 20
 *   2026-04-02  succession: PostgreSQL was upgraded to 16 on 2026-03-15
 *   2026-05-01  correction: CI has always run on Node 22, not Node 20
 * It leaves five facts: pg14 and node20 invalidated; pg14-ended, pg16 and node22 live.
 * A second copy can be written in another namespace, with a prefix on every identifier.
 */
export async function writeTimeline(store: MemoryStore, place: FixturePlace = EXAMPLE_PLACE): Promise<void> {
  const { namespace, prefix } = place;
  const id = (name: string): string => `${prefix}${name}`;
  const commits: readonly ChangeSet[] = [
    firstCommit(place),
    changeSet(id('op-2'), '2026-04-02', successionChanges(place), {
      namespace,
      operation: 'succession',
      reasonCode: 'reported_ended',
      explainedBySourceId: id('s-2'),
    }),
    changeSet(
      id('op-3'),
      '2026-05-01',
      [
        {
          kind: 'record_source',
          source: source(id('s-3'), '2026-05-01', 'CI has always been on Node 22, not 20.', namespace),
        },
        recordFact(
          fact(id('node22'), NODE, 'Node 22', {
            namespace,
            subjectEntityId: id('e-repo'),
            createdAt: at('2026-05-01'),
          }),
          {
            sourceIds: [id('s-3')],
            embedding: new Float32Array([0, 0.9, 0.1, 0]),
          },
        ),
        { kind: 'invalidate_fact', factId: id('node20'), supersededByFactId: id('node22') },
      ],
      { namespace, operation: 'correction', reasonCode: 'reported_wrong', explainedBySourceId: id('s-3') },
    ),
  ];
  for (const commit of commits) {
    const result = await store.commit(commit);
    if (!result.ok) throw new Error(`The fixture could not be written: ${result.error.message}`);
  }
}

type ListQuery = Parameters<MemoryStore['listFacts']>[0];

/** Lists facts with every filter open unless given, and returns their identifiers in the order the store gave them. */
export async function listFactIds(
  store: MemoryStore,
  time: ListQuery['time'],
  filters: Partial<ListQuery> = {},
): Promise<string[]> {
  const listed = await store.listFacts({
    namespace: NAMESPACE,
    subjectEntityId: null,
    predicate: null,
    touchingEntityIds: null,
    supersededByFactId: null,
    time,
    limit: 100,
    access: null,
    ...filters,
  });
  if (!listed.ok) throw new Error(listed.error.message);
  return listed.value.map((found) => found.fact.id);
}

async function auditEntries(store: MemoryStore, targetKind: AuditEntry['targetKind'], targetId: string) {
  const listed = await store.listAuditEntries({ namespace: NAMESPACE, targetKind, targetId });
  if (!listed.ok) throw new Error(listed.error.message);
  return listed.value;
}

/** Everything a refusal must leave unchanged: every fact row, and the audit entries of the fixture's rows. */
async function snapshot(store: MemoryStore): Promise<string> {
  const facts = await store.listFacts({
    namespace: NAMESPACE,
    subjectEntityId: null,
    predicate: null,
    touchingEntityIds: null,
    supersededByFactId: null,
    time: 'all',
    limit: 1000,
    access: null,
  });
  const audit = [];
  for (const [kind, id] of [
    ['entity', 'e-repo'],
    ['source', 's-1'],
    ['fact', 'pg14'],
    ['fact', 'pg16'],
    ['fact', 'node20'],
    ['fact', 'node22'],
  ] as const) {
    audit.push(await auditEntries(store, kind, id));
  }
  return JSON.stringify([facts, audit]);
}

/** The code a commit fails with, or null when it succeeds. */
async function commitCode(store: MemoryStore, set: ChangeSet): Promise<string | null> {
  const result = await store.commit(set);
  return result.ok ? null : result.error.code;
}

function registerTimeReadsCommitAndRefusals(createStore: () => Promise<MemoryStore>): number {
  let registered = 0;
  let store: MemoryStore;
  const test = (name: string, run: () => Promise<void>): void => {
    registered += 1;
    it(name, run);
  };

  beforeEach(async () => {
    store = await createStore();
    await writeTimeline(store);
  });
  afterEach(async () => {
    await store.close();
  });

  const time = (validAt: string, knownAt: string): TimeFilter => ({
    validAt: at(validAt),
    knownAt: at(knownAt),
  });
  const sorted = async (filter: TimeFilter): Promise<string[]> => (await listFactIds(store, filter)).sort();

  // --- The time table ---
  test('T1: as of now, known at now, returns only the current facts', async () => {
    expect(await sorted({ validAt: NOW, knownAt: NOW })).toEqual(['node22', 'pg16']);
  });
  test('T2: as of 2026-02-01, known at now, returns what was true then as it is believed today', async () => {
    expect(await sorted({ validAt: at('2026-02-01'), knownAt: NOW })).toEqual(['node22', 'pg14-ended']);
  });
  test('T3: as of 2026-03-15, the day of the upgrade, known at now, a fact is not valid at its own end', async () => {
    expect(await sorted({ validAt: at('2026-03-15'), knownAt: NOW })).toEqual(['node22', 'pg16']);
  });
  test('T4: as of 2026-02-01, known at 2026-02-01, returns what was believed then', async () => {
    expect(await sorted(time('2026-02-01', '2026-02-01'))).toEqual(['node20', 'pg14']);
  });
  test('T5: as of 2026-04-01, known at 2026-04-01, the upgrade was not yet recorded', async () => {
    expect(await sorted(time('2026-04-01', '2026-04-01'))).toEqual(['node20', 'pg14']);
  });
  test('T6: as of 2026-04-10, known at 2026-04-10, the upgrade is known and the correction is not', async () => {
    expect(await sorted(time('2026-04-10', '2026-04-10'))).toEqual(['node20', 'pg16']);
  });
  test('T7: as of 2026-01-01, known at 2026-01-01, nothing had been recorded', async () => {
    expect(await sorted(time('2026-01-01', '2026-01-01'))).toEqual([]);
  });
  test('T8: as of 2026-04-02, known at the instant of the succession, a fact is believed from its recording and no longer at its invalidation', async () => {
    expect(await sorted(time('2026-04-02', '2026-04-02T00:00:00.000Z'))).toEqual(['node20', 'pg16']);
  });

  // --- Structural reads ---
  test('R1: getFact returns an invalidated fact with its supersession link', async () => {
    const found = await store.getFact({ namespace: NAMESPACE, factId: 'pg14', access: null });
    expect(found.ok && found.value?.fact).toMatchObject({
      id: 'pg14',
      invalidatedAt: at('2026-04-02'),
      supersededByFactId: 'pg14-ended',
    });
  });
  test('R2: getFact returns a fact with its subject and all its sources', async () => {
    const found = await store.getFact({ namespace: NAMESPACE, factId: 'pg14-ended', access: null });
    expect(found.ok && found.value?.subject).toMatchObject({
      id: 'e-repo',
      name: 'example',
      type: 'repository',
    });
    expect(found.ok && found.value?.objectEntity).toBeNull();
    expect(found.ok && found.value?.sources.map((s) => s.id).sort()).toEqual(['s-1', 's-2']);
  });
  test('R3: getFact returns null for an unknown identifier', async () => {
    expect(await store.getFact({ namespace: NAMESPACE, factId: 'unknown', access: null })).toEqual({
      ok: true,
      value: null,
    });
  });
  test('R4: listFacts with all returns every row of a predicate, invalidated ones included', async () => {
    expect((await listFactIds(store, 'all', { predicate: DATABASE })).sort()).toEqual([
      'pg14',
      'pg14-ended',
      'pg16',
    ]);
  });
  test('R5: listFacts returns the facts that a given fact superseded', async () => {
    expect(await listFactIds(store, 'all', { supersededByFactId: 'pg14-ended' })).toEqual(['pg14']);
  });
  test('R6: listFacts with a subject and a predicate returns only facts that match both', async () => {
    expect((await listFactIds(store, 'all', { subjectEntityId: 'e-repo', predicate: NODE })).sort()).toEqual([
      'node20',
      'node22',
    ]);
    expect(await listFactIds(store, 'all', { subjectEntityId: 'e-unknown', predicate: NODE })).toEqual([]);
    expect(
      await listFactIds(store, 'all', { subjectEntityId: 'e-repo', predicate: 'unknown_predicate' }),
    ).toEqual([]);
  });
  test('R7: listFacts returns the facts that touch an entity as subject or as object', async () => {
    const added = await store.commit(
      changeSet('op-r7', '2026-06-01', [
        { kind: 'create_entity', entity: entity('e-zod', 'zod', 'dependency') },
        recordFact(
          fact('dep-zod', 'depends_on', 'zod', {
            object: { kind: 'entity', entityId: 'e-zod' },
            createdAt: at('2026-06-01'),
          }),
          { singleValued: false },
        ),
        recordFact(
          fact('zod-licence', 'has_licence', 'MIT', {
            subjectEntityId: 'e-zod',
            createdAt: at('2026-06-01'),
          }),
          { singleValued: false },
        ),
      ]),
    );
    expect(added.ok).toBe(true);
    const listed = await store.listFacts({
      namespace: NAMESPACE,
      subjectEntityId: null,
      predicate: null,
      touchingEntityIds: ['e-zod'],
      supersededByFactId: null,
      time: 'all',
      limit: 100,
      access: null,
    });
    expect(listed.ok && listed.value.map((found) => found.fact.id).sort()).toEqual([
      'dep-zod',
      'zod-licence',
    ]);
    const withObject = listed.ok ? listed.value.find((found) => found.fact.id === 'dep-zod') : undefined;
    expect(withObject?.objectEntity).toMatchObject({ id: 'e-zod', name: 'zod', type: 'dependency' });
  });
  test('R8: listFacts returns the newest fact first and no more than the limit', async () => {
    const all = await store.listFacts({
      namespace: NAMESPACE,
      subjectEntityId: null,
      predicate: null,
      touchingEntityIds: null,
      supersededByFactId: null,
      time: 'all',
      limit: 100,
      access: null,
    });
    const recordedTimes = all.ok ? all.value.map((found) => found.fact.createdAt) : [];
    expect(recordedTimes).toEqual([...recordedTimes].sort().reverse());
    const limited = await listFactIds(store, 'all', { limit: 2 });
    expect(limited).toHaveLength(2);
    expect(limited[0]).toBe('node22');
  });
  test('R9: findEntities matches the normalised name, for one type or for every type', async () => {
    const added = await store.commit(
      changeSet('op-r9', '2026-06-01', [
        { kind: 'create_entity', entity: entity('e-example-dep', 'Example', 'dependency') },
      ]),
    );
    expect(added.ok).toBe(true);
    const anyType = await store.findEntities({ namespace: NAMESPACE, name: '  EXAMPLE ', type: null });
    expect(anyType.ok && anyType.value.map((found) => found.id).sort()).toEqual(['e-example-dep', 'e-repo']);
    const oneType = await store.findEntities({
      namespace: NAMESPACE,
      name: '  EXAMPLE ',
      type: 'repository',
    });
    expect(oneType.ok && oneType.value.map((found) => found.id)).toEqual(['e-repo']);
    expect(await store.findEntities({ namespace: NAMESPACE, name: 'another', type: null })).toEqual({
      ok: true,
      value: [],
    });
  });
  test('R10: a read with a limit below 1 returns invalid_input', async () => {
    const listed = await store.listFacts({
      namespace: NAMESPACE,
      subjectEntityId: null,
      predicate: null,
      touchingEntityIds: null,
      supersededByFactId: null,
      time: 'all',
      limit: 0,
      access: null,
    });
    expect(listed.ok ? null : listed.error.code).toBe('invalid_input');
  });
  test('R11: listFacts with live returns every live fact at any valid time and no invalidated one', async () => {
    expect((await listFactIds(store, 'live', { predicate: DATABASE })).sort()).toEqual([
      'pg14-ended',
      'pg16',
    ]);
  });
  test('R12: getSource returns a source by its identifier with all its fields', async () => {
    expect(await store.getSource({ namespace: NAMESPACE, sourceId: 's-2' })).toEqual({
      ok: true,
      value: source('s-2', '2026-04-02', 'We upgraded to PostgreSQL 16 on 15 March.'),
    });
  });
  test('R13: getSource returns a source that no fact is linked to', async () => {
    const lone = source('s-lone', '2026-06-01', 'That fact was wrong: we never used it.');
    expect(
      (await store.commit(changeSet('op-r13', '2026-06-01', [{ kind: 'record_source', source: lone }]))).ok,
    ).toBe(true);
    expect(await store.getSource({ namespace: NAMESPACE, sourceId: 's-lone' })).toEqual({
      ok: true,
      value: lone,
    });
  });
  test('R14: getSource returns null for an unknown identifier', async () => {
    expect(await store.getSource({ namespace: NAMESPACE, sourceId: 'unknown' })).toEqual({
      ok: true,
      value: null,
    });
  });

  // --- Commit ---
  test('C1: a change set whose last change fails applies none of its changes', async () => {
    const before = await snapshot(store);
    const result = await store.commit(
      changeSet('op-c1', '2026-06-01', [
        { kind: 'create_entity', entity: entity('e-new', 'new thing', 'dependency') },
        { kind: 'record_source', source: source('s-new', '2026-06-01', 'A new note.') },
        recordFact(fact('f-new', 'depends_on', 'new thing', { createdAt: at('2026-06-01') }), {
          sourceIds: ['s-new'],
          singleValued: false,
        }),
        { kind: 'invalidate_fact', factId: 'missing', supersededByFactId: null },
      ]),
    );
    expect(result.ok ? null : result.error.code).toBe('not_found');
    expect(await snapshot(store)).toBe(before);
    expect(await store.findEntities({ namespace: NAMESPACE, name: 'new thing', type: null })).toEqual({
      ok: true,
      value: [],
    });
    expect(await store.getSource({ namespace: NAMESPACE, sourceId: 's-new' })).toEqual({
      ok: true,
      value: null,
    });
    expect(await store.getFact({ namespace: NAMESPACE, factId: 'f-new', access: null })).toEqual({
      ok: true,
      value: null,
    });
    expect(await auditEntries(store, 'entity', 'e-new')).toEqual([]);
  });
  test('C2: a commit writes one audit entry per change, in order, with one operation identifier', async () => {
    const targets = [
      ['source', 's-2'],
      ['fact', 'pg14-ended'],
      ['fact', 'pg14'],
      ['fact', 'pg16'],
    ] as const;
    const written = [];
    for (const [kind, id] of targets)
      written.push(...(await auditEntries(store, kind, id)).filter((entry) => entry.operationId === 'op-2'));
    written.sort((a, b) => a.id - b.id);
    expect(written.map((entry) => `${entry.action}:${entry.targetId}`)).toEqual([
      'source.recorded:s-2',
      'fact.recorded:pg14-ended',
      'fact.invalidated:pg14',
      'fact.recorded:pg16',
    ]);
    expect(
      written.every(
        (entry) =>
          entry.operation === 'succession' &&
          entry.sourceId === 's-2' &&
          entry.occurredAt === at('2026-04-02'),
      ),
    ).toBe(true);
    const receipt = await (await createStoreWithFirstCommit()).commit(
      changeSet('op-2', '2026-04-02', SUCCESSION_CHANGES, {
        operation: 'succession',
        reasonCode: 'reported_ended',
      }),
    );
    expect(receipt).toEqual({
      ok: true,
      value: { operationId: 'op-2', auditEntryCount: SUCCESSION_CHANGES.length },
    });
  });
  test('C3: listAuditEntries returns the entries of one fact in the order they were written', async () => {
    const entries = await auditEntries(store, 'fact', 'pg14');
    expect(entries.map((entry) => [entry.action, entry.operation])).toEqual([
      ['fact.recorded', 'remember'],
      ['fact.invalidated', 'succession'],
    ]);
    expect(entries[1]?.detail).toEqual({ supersededByFactId: 'pg14-ended' });
    expect(entries[1]?.reasonCode).toBe('reported_ended');
  });
  test('C4: attaching a source to a live fact writes no fact and one audit entry', async () => {
    const before = await listFactIds(store, 'all');
    const result = await store.commit(
      changeSet('op-c4', '2026-06-01', [{ kind: 'attach_source', factId: 'pg16', sourceId: 's-1' }], {
        reasonCode: 'restated',
      }),
    );
    expect(result).toEqual({ ok: true, value: { operationId: 'op-c4', auditEntryCount: 1 } });
    expect(await listFactIds(store, 'all')).toEqual(before);
    const found = await store.getFact({ namespace: NAMESPACE, factId: 'pg16', access: null });
    expect(found.ok && found.value?.sources.map((s) => s.id).sort()).toEqual(['s-1', 's-2']);
    expect(
      (await auditEntries(store, 'fact', 'pg16')).filter((entry) => entry.action === 'fact.source_attached'),
    ).toHaveLength(1);
  });
  test('C5: a fact recorded with a copied vector can be read, and copying from a missing fact returns not_found', async () => {
    const copied = recordFact(
      fact('pg16-note', 'has_note', 'upgraded in March', { createdAt: at('2026-06-01') }),
      {
        sourceIds: ['s-2'],
        embedding: { copyFromFactId: 'pg16' },
        singleValued: false,
      },
    );
    expect((await store.commit(changeSet('op-c5', '2026-06-01', [copied]))).ok).toBe(true);
    const found = await store.getFact({ namespace: NAMESPACE, factId: 'pg16-note', access: null });
    expect(found.ok && found.value?.fact.id).toBe('pg16-note');
    const fromMissing = recordFact(fact('f-x', 'has_note', 'x', { createdAt: at('2026-06-01') }), {
      embedding: { copyFromFactId: 'missing' },
      singleValued: false,
    });
    expect(await commitCode(store, changeSet('op-c5b', '2026-06-01', [fromMissing]))).toBe('not_found');
  });
  test('C6: no commit ever reduces the number of facts', async () => {
    const count = async (): Promise<number> => (await listFactIds(store, 'all')).length;
    expect(await count()).toBe(5);
    await store.commit(
      changeSet(
        'op-c6a',
        '2026-06-01',
        [{ kind: 'invalidate_fact', factId: 'pg16', supersededByFactId: null }],
        { operation: 'retraction', reasonCode: 'reported_wrong' },
      ),
    );
    expect(await count()).toBe(5);
    await store.commit(
      changeSet('op-c6b', '2026-06-02', [
        recordFact(
          fact('pg17', DATABASE, 'PostgreSQL 17', {
            validFrom: at('2026-06-01'),
            createdAt: at('2026-06-02'),
          }),
          { sourceIds: ['s-2'] },
        ),
      ]),
    );
    expect(await count()).toBe(6);
    await store.commit(
      changeSet('op-c6c', '2026-06-03', [
        { kind: 'invalidate_fact', factId: 'missing', supersededByFactId: null },
      ]),
    );
    expect(await count()).toBe(6);
  });
  test('C7: the detail of an audit entry is the one fixed for its action', async () => {
    const detail = async (kind: 'entity' | 'source' | 'fact', id: string, action: string) =>
      (await auditEntries(store, kind, id)).find((entry) => entry.action === action)?.detail;
    expect(await detail('fact', 'pg14-ended', 'fact.recorded')).toEqual({ revisesFactId: 'pg14' });
    expect(await detail('fact', 'pg16', 'fact.recorded')).toBeNull();
    expect(await detail('fact', 'node22', 'fact.recorded')).toBeNull();
    expect(await detail('entity', 'e-repo', 'entity.created')).toBeNull();
    expect(await detail('source', 's-1', 'source.recorded')).toBeNull();
    expect(await detail('fact', 'node20', 'fact.invalidated')).toEqual({ supersededByFactId: 'node22' });
    await store.commit(
      changeSet('op-c7', '2026-06-01', [{ kind: 'attach_source', factId: 'pg16', sourceId: 's-3' }], {
        reasonCode: 'restated',
      }),
    );
    expect(await detail('fact', 'pg16', 'fact.source_attached')).toEqual({ sourceId: 's-3' });
  });
  test('C8: changes apply in the order given, so a fact listed before its entity is refused', async () => {
    const set = changeSet('op-c8', '2026-06-01', [
      recordFact(
        fact('f-early', 'has_note', 'x', { subjectEntityId: 'e-late', createdAt: at('2026-06-01') }),
        { singleValued: false },
      ),
      { kind: 'create_entity', entity: entity('e-late', 'late', 'dependency') },
    ]);
    expect(await commitCode(store, set)).toBe('not_found');
    expect(await store.findEntities({ namespace: NAMESPACE, name: 'late', type: null })).toEqual({
      ok: true,
      value: [],
    });
  });
  test('C9: an ended copy of a fact whose object is an entity names the fact it revises', async () => {
    const usesRedis = fact('uses-redis', 'depends_on', '', {
      object: { kind: 'entity', entityId: 'e-redis' },
      createdAt: at('2026-06-01'),
    });
    const recorded = await store.commit(
      changeSet('op-c9a', '2026-06-01', [
        { kind: 'create_entity', entity: entity('e-redis', 'redis', 'dependency') },
        recordFact(usesRedis, { singleValued: false }),
      ]),
    );
    const revised = await store.commit(
      changeSet(
        'op-c9b',
        '2026-06-02',
        [
          recordFact(
            { ...usesRedis, id: 'uses-redis-ended', validTo: at('2026-06-01'), createdAt: at('2026-06-02') },
            { embedding: { copyFromFactId: 'uses-redis' }, singleValued: false },
          ),
          { kind: 'invalidate_fact', factId: 'uses-redis', supersededByFactId: 'uses-redis-ended' },
        ],
        { operation: 'revision', reasonCode: 'reported_ended' },
      ),
    );
    expect([recorded.ok, revised.ok]).toEqual([true, true]);
    const [entry] = (await auditEntries(store, 'fact', 'uses-redis-ended')).filter(
      (one) => one.action === 'fact.recorded',
    );
    expect(entry?.detail).toEqual({ revisesFactId: 'uses-redis' });
  });
  test('C10: a replacement with another object, object kind, subject or predicate names no revised fact', async () => {
    // Each wrong fact is replaced by one that keeps as much of it as possible and differs in
    // one part, so that only a copy with the same subject, predicate and object counts as a revision.
    const depends = (id: string, value: string, fields: Partial<Fact> = {}) =>
      fact(id, 'depends_on', value, { createdAt: at('2026-06-01'), ...fields });
    const replacements: readonly { readonly wrong: Fact; readonly right: Fact }[] = [
      {
        wrong: depends('dep-keydb', '', { object: { kind: 'entity', entityId: 'e-keydb' } }),
        right: depends('dep-valkey', '', { object: { kind: 'entity', entityId: 'e-valkey' } }),
      },
      {
        wrong: depends('dep-jest', 'vitest'),
        right: depends('dep-vitest', '', { object: { kind: 'entity', entityId: 'e-vitest' } }),
      },
      {
        wrong: depends('dep-lodash', 'lodash'),
        right: depends('dep-lodash-other', 'lodash', { subjectEntityId: 'e-other' }),
      },
      {
        wrong: depends('dep-moment', 'moment'),
        right: fact('note-moment', 'has_note', 'moment', { createdAt: at('2026-06-01') }),
      },
    ];
    const created = await store.commit(
      changeSet('op-c10', '2026-06-01', [
        { kind: 'create_entity', entity: entity('e-vitest', 'vitest', 'dependency') },
        { kind: 'create_entity', entity: entity('e-other', 'other') },
        { kind: 'create_entity', entity: entity('e-keydb', 'keydb', 'dependency') },
        { kind: 'create_entity', entity: entity('e-valkey', 'valkey', 'dependency') },
        ...replacements.map(({ wrong }) => recordFact(wrong, { singleValued: false })),
      ]),
    );
    expect(created.ok).toBe(true);

    for (const [index, { wrong, right }] of replacements.entries()) {
      const corrected = await store.commit(
        changeSet(
          `op-c10-${index}`,
          '2026-06-02',
          [
            recordFact({ ...right, createdAt: at('2026-06-02') }, { singleValued: false }),
            { kind: 'invalidate_fact', factId: wrong.id, supersededByFactId: right.id },
          ],
          { operation: 'correction', reasonCode: 'reported_wrong' },
        ),
      );
      expect(corrected.ok, right.id).toBe(true);
      const [entry] = (await auditEntries(store, 'fact', right.id)).filter(
        (one) => one.action === 'fact.recorded',
      );
      expect(entry?.detail, right.id).toBeNull();
    }
  });

  // --- Refusals: each leaves memory unchanged ---
  const refuses = (
    name: string,
    expected: string,
    build: () => ChangeSet,
    check?: (relatedFactIds: readonly string[]) => void,
  ): void => {
    test(name, async () => {
      const before = await snapshot(store);
      const result = await store.commit(build());
      expect(result.ok ? null : result.error.code).toBe(expected);
      if (!result.ok) check?.(result.error.relatedFactIds);
      expect(await snapshot(store)).toBe(before);
    });
  };
  const later = { occurredAt: at('2026-06-01') };
  const note = (id: string, fields: Partial<Fact> = {}) =>
    fact(id, 'has_note', 'x', { createdAt: at('2026-06-01'), ...fields });

  refuses('F1: invalidating a missing fact returns not_found', 'not_found', () =>
    changeSet('op-f1', '2026-06-01', [
      { kind: 'invalidate_fact', factId: 'missing', supersededByFactId: null },
    ]),
  );
  refuses(
    'F2: invalidating a fact twice returns already_invalidated and names the superseding fact',
    'already_invalidated',
    () =>
      changeSet('op-f2', '2026-06-01', [
        { kind: 'invalidate_fact', factId: 'pg14', supersededByFactId: null },
      ]),
    (relatedFactIds) => expect(relatedFactIds).toEqual(['pg14-ended']),
  );
  refuses(
    'F3: attaching a source to a fact that is no longer live returns already_invalidated',
    'already_invalidated',
    () => changeSet('op-f3', '2026-06-01', [{ kind: 'attach_source', factId: 'node20', sourceId: 's-3' }]),
  );
  refuses('F4: a fact with no source returns invalid_input', 'invalid_input', () =>
    changeSet('op-f4', '2026-06-01', [
      malformed<Change>({ ...recordFact(note('f-x'), { singleValued: false }), sourceIds: [] }),
    ]),
  );
  refuses('F5: a fact whose valid period is reversed or empty returns invalid_input', 'invalid_input', () =>
    changeSet('op-f5', '2026-06-01', [
      recordFact(note('f-x', { validFrom: at('2026-03-01'), validTo: at('2026-03-01') }), {
        singleValued: false,
      }),
    ]),
  );
  refuses('F5b: a fact whose valid period ends before it starts returns invalid_input', 'invalid_input', () =>
    changeSet('op-f5b', '2026-06-01', [
      recordFact(note('f-x', { validFrom: at('2026-03-01'), validTo: at('2026-02-01') }), {
        singleValued: false,
      }),
    ]),
  );
  refuses(
    'F6: a row that carries another namespace than its change set returns invalid_input',
    'invalid_input',
    () =>
      changeSet('op-f6', '2026-06-01', [
        recordFact(note('f-x', { namespace: 'repo:other' }), { singleValued: false }),
      ]),
  );
  refuses(
    'F7: a second entity with the same type and normalised name returns already_exists',
    'already_exists',
    () =>
      changeSet('op-f7', '2026-06-01', [{ kind: 'create_entity', entity: entity('e-repo-2', '  EXAMPLE ') }]),
  );
  refuses('F8: a fact whose identifier is already used returns already_exists', 'already_exists', () =>
    changeSet('op-f8', '2026-06-01', [recordFact(note('pg16'), { singleValued: false })]),
  );
  refuses('F9: a fact whose subject entity does not exist returns not_found', 'not_found', () =>
    changeSet('op-f9', '2026-06-01', [
      recordFact(note('f-x', { subjectEntityId: 'e-missing' }), { singleValued: false }),
    ]),
  );
  refuses('F10: a fact whose source does not exist returns not_found', 'not_found', () =>
    changeSet(
      'op-f10',
      '2026-06-01',
      [recordFact(note('f-x'), { sourceIds: ['s-missing'], singleValued: false })],
      later,
    ),
  );

  // --- Confidence history (FL-045) ---
  // A cache recorded at 0.9 on 2026-06-01 and adjusted to 0.4 on 2026-07-01.
  const RECORDED = '2026-06-01';
  const ADJUSTED = '2026-07-01';
  const adjust = (factId: string, confidence: number): Change => ({
    kind: 'adjust_confidence',
    factId,
    confidence,
  });
  const adjusted = { operation: 'confidence_adjustment', reasonCode: 'stated' } as const;
  const recordCache = async (): Promise<void> => {
    const recorded = await store.commit(
      changeSet('op-cache', RECORDED, [
        recordFact(fact('redis', 'uses_cache', 'Redis', { createdAt: at(RECORDED), confidence: 0.9 }), {
          singleValued: false,
          embedding: new Float32Array([0, 0, 1, 0]),
        }),
      ]),
    );
    if (!recorded.ok) throw new Error(recorded.error.message);
  };
  const adjustCache = async (): Promise<void> => {
    const result = await store.commit(changeSet('op-adjust', ADJUSTED, [adjust('redis', 0.4)], adjusted));
    if (!result.ok) throw new Error(result.error.message);
  };
  const confidenceOf = async (time: TimeFilter | 'live' | 'all'): Promise<number | undefined> => {
    const listed = await store.listFacts({
      namespace: NAMESPACE,
      subjectEntityId: null,
      predicate: 'uses_cache',
      touchingEntityIds: null,
      supersededByFactId: null,
      time,
      limit: 10,
      access: null,
    });
    if (!listed.ok) throw new Error(listed.error.message);
    return listed.value[0]?.fact.confidence;
  };

  test('Q1: a read returns the confidence that held at its known-at date', async () => {
    await recordCache();
    await adjustCache();

    expect(await confidenceOf({ validAt: NOW, knownAt: at('2026-06-15') })).toBe(0.9);
    expect(await confidenceOf({ validAt: NOW, knownAt: at(ADJUSTED) })).toBe(0.4);
    expect(await confidenceOf({ validAt: NOW, knownAt: NOW })).toBe(0.4);
  });
  test('Q2: getFact, and listFacts with live or all, return the latest confidence', async () => {
    await recordCache();
    await adjustCache();

    const found = await store.getFact({ namespace: NAMESPACE, factId: 'redis', access: null });
    expect(found.ok && found.value?.fact.confidence).toBe(0.4);
    expect(await confidenceOf('live')).toBe(0.4);
    expect(await confidenceOf('all')).toBe(0.4);
  });
  test('Q3: as of now, known at now, both search lanes return the adjusted confidence', async () => {
    await recordCache();
    await adjustCache();
    const now = { validAt: NOW, knownAt: NOW };

    const byKeyword = await store.searchFactsByKeyword({
      namespace: NAMESPACE,
      text: 'Redis',
      time: now,
      limit: 5,
      access: null,
    });
    const byVector = await store.searchFactsByVector({
      namespace: NAMESPACE,
      vector: new Float32Array([0, 0, 1, 0]),
      time: now,
      limit: 1,
      access: null,
    });

    expect(byKeyword.ok && byKeyword.value.map(({ fact }) => [fact.id, fact.confidence])).toEqual([
      ['redis', 0.4],
    ]);
    expect(byVector.ok && byVector.value.map(({ fact }) => [fact.id, fact.confidence])).toEqual([
      ['redis', 0.4],
    ]);
  });
  test('Q4: an adjustment leaves the fact identifier, its recorded time and the number of facts unchanged', async () => {
    await recordCache();
    const before = await listFactIds(store, 'all');

    await adjustCache();

    expect(await listFactIds(store, 'all')).toEqual(before);
    const found = await store.getFact({ namespace: NAMESPACE, factId: 'redis', access: null });
    expect(found.ok && found.value?.fact).toMatchObject({
      id: 'redis',
      createdAt: at(RECORDED),
      invalidatedAt: null,
      purgedAt: null,
    });
  });
  test('Q5: each adjustment writes one audit entry with the previous and the new confidence', async () => {
    await recordCache();
    await adjustCache();

    const entries = (await auditEntries(store, 'fact', 'redis')).filter(
      (entry) => entry.action === 'fact.confidence_adjusted',
    );
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      operation: 'confidence_adjustment',
      detail: { previousConfidence: 0.9, confidence: 0.4 },
      occurredAt: at(ADJUSTED),
    });
  });
  test('Q6: of two adjustments at the same time, the later one recorded wins', async () => {
    await recordCache();

    const result = await store.commit(
      changeSet('op-adjust', ADJUSTED, [adjust('redis', 0.4), adjust('redis', 0.7)], adjusted),
    );

    expect(result.ok).toBe(true);
    expect(await confidenceOf({ validAt: NOW, knownAt: at(ADJUSTED) })).toBe(0.7);
    const entries = (await auditEntries(store, 'fact', 'redis')).filter(
      (entry) => entry.action === 'fact.confidence_adjusted',
    );
    expect(entries.map((entry) => entry.detail)).toEqual([
      { previousConfidence: 0.9, confidence: 0.4 },
      { previousConfidence: 0.4, confidence: 0.7 },
    ]);
  });
  refuses('Q7: a confidence above 1 returns invalid_input', 'invalid_input', () =>
    changeSet('op-q7', '2026-06-01', [adjust('pg16', 1.5)], adjusted),
  );
  refuses('Q8: adjusting a missing fact returns not_found', 'not_found', () =>
    changeSet('op-q8', '2026-06-01', [adjust('missing', 0.4)], adjusted),
  );
  refuses(
    'Q9: adjusting an invalidated fact returns already_invalidated and names the superseding fact',
    'already_invalidated',
    () => changeSet('op-q9', '2026-06-01', [adjust('pg14', 0.4)], adjusted),
    (related) => expect(related).toEqual(['pg14-ended']),
  );

  // --- Feedback (FL-046) ---
  const feedbackOn = (factId: string, fields: Partial<Feedback> = {}): Change => ({
    kind: 'record_feedback',
    feedback: {
      id: 'fb-1',
      namespace: NAMESPACE,
      factId,
      signal: 'wrong',
      trigger: 'agent',
      sourceId: null,
      recordedAt: at('2026-06-01'),
      ...fields,
    },
  });
  const given = { operation: 'feedback', reasonCode: 'feedback_given' } as const;

  test('G1: feedback writes one audit entry about the feedback, and changes no fact', async () => {
    const before = await snapshot(store);

    const result = await store.commit(changeSet('op-g1', '2026-06-01', [feedbackOn('pg16')], given));

    expect(result.ok).toBe(true);
    expect(await auditEntries(store, 'feedback', 'fb-1')).toMatchObject([
      {
        action: 'feedback.recorded',
        operation: 'feedback',
        reasonCode: 'feedback_given',
        detail: { factId: 'pg16' },
      },
    ]);
    expect(await snapshot(store)).toBe(before);
  });
  test('G2: feedback with a source records the source and the feedback in one commit', async () => {
    const result = await store.commit(
      changeSet(
        'op-g2',
        '2026-06-01',
        [
          {
            kind: 'record_source',
            source: source('s-feedback', '2026-06-01', 'That is no longer the version.'),
          },
          feedbackOn('pg16', { signal: 'outdated', sourceId: 's-feedback' }),
        ],
        { ...given, explainedBySourceId: 's-feedback' },
      ),
    );

    expect(result.ok).toBe(true);
    const entries = [
      ...(await auditEntries(store, 'source', 's-feedback')),
      ...(await auditEntries(store, 'feedback', 'fb-1')),
    ];
    expect(entries.map((entry) => [entry.action, entry.operationId, entry.sourceId])).toEqual([
      ['source.recorded', 'op-g2', 's-feedback'],
      ['feedback.recorded', 'op-g2', 's-feedback'],
    ]);
  });
  test('G3: feedback on an invalidated fact is recorded', async () => {
    const result = await store.commit(changeSet('op-g3', '2026-06-01', [feedbackOn('pg14')], given));

    expect(result.ok).toBe(true);
    expect(await auditEntries(store, 'feedback', 'fb-1')).toHaveLength(1);
  });
  refuses('G4: feedback on a missing fact returns not_found', 'not_found', () =>
    changeSet('op-g4', '2026-06-01', [feedbackOn('missing')], given),
  );
  refuses('G5: feedback that names a missing source returns not_found', 'not_found', () =>
    changeSet('op-g5', '2026-06-01', [feedbackOn('pg16', { sourceId: 's-missing' })], given),
  );
  refuses('G6: a second feedback with the same identifier returns already_exists', 'already_exists', () =>
    changeSet('op-g6', '2026-06-01', [feedbackOn('pg16'), feedbackOn('node22')], given),
  );

  // --- Verification (FL-049) ---
  const verify = (factId: string, fields: Partial<FactVerification> = {}): Change => ({
    kind: 'record_verification',
    verification: {
      id: 'vr-1',
      namespace: NAMESPACE,
      factId,
      outcome: 'confirmed',
      method: 'deterministic',
      verifiedAt: at('2026-06-01'),
      ...fields,
    },
  });
  const verifying = {
    operation: 'verification',
    trigger: 'maintenance',
    reasonCode: 'verification_due',
  } as const;

  test('E1: a verification writes one audit entry on the fact, naming it, and changes no fact', async () => {
    const before = await store.listFacts({
      namespace: NAMESPACE,
      subjectEntityId: null,
      predicate: null,
      touchingEntityIds: null,
      supersededByFactId: null,
      time: 'all',
      limit: 100,
      access: null,
    });
    const entriesBefore = await auditEntries(store, 'fact', 'pg16');

    const result = await store.commit(changeSet('op-e1', '2026-06-01', [verify('pg16')], verifying));

    expect(result.ok).toBe(true);
    expect((await auditEntries(store, 'fact', 'pg16')).slice(entriesBefore.length)).toMatchObject([
      {
        operationId: 'op-e1',
        operation: 'verification',
        action: 'fact.verified',
        trigger: 'maintenance',
        reasonCode: 'verification_due',
        detail: { verificationId: 'vr-1' },
      },
    ]);
    expect(
      await store.listFacts({
        namespace: NAMESPACE,
        subjectEntityId: null,
        predicate: null,
        touchingEntityIds: null,
        supersededByFactId: null,
        time: 'all',
        limit: 100,
        access: null,
      }),
    ).toEqual(before);
  });
  refuses('E2: verifying a missing fact returns not_found', 'not_found', () =>
    changeSet('op-e2', '2026-06-01', [verify('missing')], verifying),
  );
  refuses(
    'E3: verifying an invalidated fact returns already_invalidated and names the superseding fact',
    'already_invalidated',
    () => changeSet('op-e3', '2026-06-01', [verify('pg14')], verifying),
    (related) => expect(related).toEqual(['pg14-ended']),
  );
  refuses('E4: a verification with an outcome outside the list returns invalid_input', 'invalid_input', () =>
    changeSet('op-e4', '2026-06-01', [verify('pg16', { outcome: malformed('probably') })], verifying),
  );
  refuses('E5: a second verification with the same identifier returns already_exists', 'already_exists', () =>
    changeSet('op-e5', '2026-06-01', [verify('pg16'), verify('node22')], verifying),
  );

  test('E6: listVerifications returns the verifications of one fact in the order recorded, and none under another namespace', async () => {
    const first = await store.commit(
      changeSet('op-e6a', '2026-06-02', [verify('pg16', { id: 'vr-a', outcome: 'inconclusive' })], verifying),
    );
    const second = await store.commit(
      changeSet(
        'op-e6b',
        '2026-06-01',
        [
          verify('pg16', { id: 'vr-b', outcome: 'confirmed', verifiedAt: at('2026-06-01') }),
          verify('node22', { id: 'vr-c' }),
        ],
        verifying,
      ),
    );
    expect([first.ok, second.ok]).toEqual([true, true]);

    const listed = await store.listVerifications({ namespace: NAMESPACE, factId: 'pg16' });
    const elsewhere = await store.listVerifications({ namespace: 'repo:other', factId: 'pg16' });

    expect(listed.ok && listed.value.map((found) => [found.id, found.outcome, found.method])).toEqual([
      ['vr-a', 'inconclusive', 'deterministic'],
      ['vr-b', 'confirmed', 'deterministic'],
    ]);
    expect(elsewhere).toEqual({ ok: true, value: [] });
  });

  // --- Listing entities (FL-053) ---
  test('X1: listEntities pages through every entity of the namespace once, in the order of their identifiers', async () => {
    const created = await store.commit(
      changeSet(
        'op-x1',
        '2026-06-01',
        ['e-b', 'e-a', 'e-c'].map(
          (id) => ({ kind: 'create_entity', entity: entity(id, `name ${id}`) }) as const,
        ),
      ),
    );
    if (!created.ok) throw new Error(created.error.message);
    const seen: string[] = [];
    let after: string | null = null;
    for (let page = 0; page < 10; page += 1) {
      const listed = await store.listEntities({ namespace: NAMESPACE, afterEntityId: after, limit: 2 });
      if (!listed.ok) throw new Error(listed.error.message);
      if (listed.value.length === 0) break;
      expect(listed.value.length).toBeLessThanOrEqual(2);
      seen.push(...listed.value.map((found) => found.id));
      after = listed.value.at(-1)?.id ?? null;
    }

    expect(seen).toEqual(['e-a', 'e-b', 'e-c', 'e-repo']);
  });
  test('X2: listEntities refuses a limit below 1 with invalid_input', async () => {
    const listed = await store.listEntities({ namespace: NAMESPACE, afterEntityId: null, limit: 0 });

    expect(listed.ok ? null : listed.error.code).toBe('invalid_input');
  });

  // --- Archiving (FL-065) ---
  const archiving = { operation: 'archive', trigger: 'person', reasonCode: 'requested' } as const;
  const archive = (factId: string, archiveId = 'ar-1'): Change => ({
    kind: 'archive_fact',
    archiveId,
    factId,
  });
  const unarchive = (factId: string): Change => ({ kind: 'unarchive_fact', factId });
  const archivedAtOf = async (factId: string) => {
    const found = await store.getFact({ namespace: NAMESPACE, factId, access: null });
    if (!found.ok || found.value === null) throw new Error(`No fact ${factId}.`);
    return found.value.archivedAt;
  };

  test('H1: archiving then unarchiving leaves the fact row as it was, writes two audit entries, and every read says whether it is archived', async () => {
    const rowBefore = await store.getFact({ namespace: NAMESPACE, factId: 'pg16', access: null });
    const entriesBefore = await auditEntries(store, 'fact', 'pg16');

    const archived = await store.commit(changeSet('op-h1a', '2026-06-01', [archive('pg16')], archiving));
    const whileArchived = await archivedAtOf('pg16');
    const listed = await store.listFacts({
      namespace: NAMESPACE,
      subjectEntityId: null,
      predicate: null,
      touchingEntityIds: null,
      supersededByFactId: null,
      time: 'live',
      limit: 10,
      access: null,
    });
    const unarchived = await store.commit(changeSet('op-h1b', '2026-06-02', [unarchive('pg16')], archiving));

    expect([archived.ok, unarchived.ok]).toEqual([true, true]);
    expect(whileArchived).toBe(at('2026-06-01'));
    expect(listed.ok && listed.value.map((found) => [found.fact.id, found.archivedAt])).toContainEqual([
      'pg16',
      at('2026-06-01'),
    ]);
    expect(await archivedAtOf('pg16')).toBeNull();
    const rowAfter = await store.getFact({ namespace: NAMESPACE, factId: 'pg16', access: null });
    expect(rowAfter.ok && rowAfter.value?.fact).toEqual(rowBefore.ok && rowBefore.value?.fact);
    expect(
      (await auditEntries(store, 'fact', 'pg16'))
        .slice(entriesBefore.length)
        .map((entry) => [entry.operation, entry.action, entry.detail]),
    ).toEqual([
      ['archive', 'fact.archived', { archiveId: 'ar-1' }],
      ['archive', 'fact.unarchived', { archiveId: 'ar-1' }],
    ]);
  });
  test('H2: an archived fact still counts for the single-value rule', async () => {
    const archived = await store.commit(changeSet('op-h2a', '2026-06-01', [archive('pg16')], archiving));
    expect(archived.ok).toBe(true);

    const second = await store.commit(
      changeSet('op-h2b', '2026-06-02', [
        recordFact(
          fact('pg17', DATABASE, 'PostgreSQL 17', {
            validFrom: at('2026-06-01'),
            createdAt: at('2026-06-02'),
          }),
          {
            sourceIds: ['s-1'],
          },
        ),
      ]),
    );

    expect(second.ok ? null : second.error.code).toBe('conflict');
  });
  test('H3: archiving a fact that is already archived returns already_exists', async () => {
    const first = await store.commit(changeSet('op-h3a', '2026-06-01', [archive('pg16')], archiving));
    expect(first.ok).toBe(true);

    const again = await store.commit(changeSet('op-h3b', '2026-06-02', [archive('pg16', 'ar-2')], archiving));

    expect(again.ok ? null : again.error.code).toBe('already_exists');
    expect(await archivedAtOf('pg16')).toBe(at('2026-06-01'));
  });
  refuses('H4: unarchiving a fact that is not archived returns already_exists', 'already_exists', () =>
    changeSet('op-h4', '2026-06-01', [unarchive('pg16')], archiving),
  );
  refuses(
    'H5: archiving an invalidated fact returns already_invalidated and names the superseding fact',
    'already_invalidated',
    () => changeSet('op-h5', '2026-06-01', [archive('pg14')], archiving),
    (related) => expect(related).toEqual(['pg14-ended']),
  );

  // --- Proposed changes (FL-043) ---
  const proposal = (
    id: string,
    proposedAt: string,
    fields: Partial<ProposedChange> = {},
  ): ProposedChange => ({
    id,
    namespace: NAMESPACE,
    storedFactId: 'pg16',
    supersession: { kind: 'correction' },
    newFact: {
      fact: {
        subjectEntityId: 'e-repo',
        predicate: DATABASE,
        object: { kind: 'value', value: 'PostgreSQL 17' },
        statement: 'The example repository runs PostgreSQL 17',
        confidence: 0.9,
        validFrom: null,
        validTo: null,
      },
      newEntities: [],
    },
    sourceId: `s-${id}`,
    reasonCode: 'judged_wrong',
    proposedAt: at(proposedAt),
    state: 'pending',
    decidedAt: null,
    ...fields,
  });
  const proposing = (proposed: ProposedChange): ChangeSet =>
    changeSet(
      `op-${proposed.id}`,
      proposed.proposedAt.slice(0, 10),
      [
        {
          kind: 'record_source',
          source: source(proposed.sourceId, proposed.proposedAt.slice(0, 10), 'We run PostgreSQL 17.'),
        },
        { kind: 'record_proposal', proposal: proposed },
      ],
      { operation: 'proposal', reasonCode: proposed.reasonCode, explainedBySourceId: proposed.sourceId },
    );
  const deciding = (
    operationId: string,
    day: string,
    proposalId: string,
    decision: 'approved' | 'rejected',
  ) =>
    changeSet(operationId, day, [{ kind: 'decide_proposal', proposalId, decision }], {
      operation: 'proposal',
      trigger: 'person',
      reasonCode: 'requested',
    });
  const pendingIds = async () => {
    const listed = await store.listPendingProposals({ namespace: NAMESPACE, access: null });
    if (!listed.ok) throw new Error(listed.error.message);
    return listed.value.map((pending) => pending.proposal.id);
  };

  test('P1: a recorded proposal is returned pending, oldest first, with its stored fact, and changes no fact', async () => {
    const before = await snapshot(store);
    const second = proposal('p-2', '2026-06-02');
    const first = proposal('p-1', '2026-06-01', {
      supersession: { kind: 'succession', changedAt: at('2026-05-20') },
    });

    const results = [await store.commit(proposing(second)), await store.commit(proposing(first))];
    const listed = await store.listPendingProposals({ namespace: NAMESPACE, access: null });

    expect(results.map((result) => result.ok)).toEqual([true, true]);
    expect(listed.ok && listed.value.map((pending) => pending.proposal)).toEqual([first, second]);
    expect(listed.ok && listed.value.map((pending) => pending.storedFact.fact.id)).toEqual(['pg16', 'pg16']);
    expect(
      (await auditEntries(store, 'proposal', 'p-1')).map((entry) => [
        entry.operation,
        entry.action,
        entry.detail,
      ]),
    ).toEqual([['proposal', 'proposal.recorded', { storedFactId: 'pg16' }]]);
    // The proposal adds a source and its own entries; every fact row and the fixture's entries are unchanged.
    expect(await snapshot(store)).toBe(before);
  });
  test('P2: an approved proposal and a rejected one are no longer returned, and each has its decision in the audit log', async () => {
    await store.commit(proposing(proposal('p-1', '2026-06-01')));
    await store.commit(proposing(proposal('p-2', '2026-06-01')));
    await store.commit(proposing(proposal('p-3', '2026-06-01')));

    const approved = await store.commit(deciding('op-d1', '2026-06-03', 'p-1', 'approved'));
    const rejected = await store.commit(deciding('op-d2', '2026-06-03', 'p-2', 'rejected'));

    expect([approved.ok, rejected.ok]).toEqual([true, true]);
    expect(await pendingIds()).toEqual(['p-3']);
    expect((await auditEntries(store, 'proposal', 'p-1')).map((entry) => entry.action)).toEqual([
      'proposal.recorded',
      'proposal.approved',
    ]);
    expect(
      (await auditEntries(store, 'proposal', 'p-2')).map((entry) => [entry.action, entry.trigger]),
    ).toEqual([
      ['proposal.recorded', 'agent'],
      ['proposal.rejected', 'person'],
    ]);
  });
  test('P3: deciding a proposal that is already decided returns already_exists and changes nothing', async () => {
    await store.commit(proposing(proposal('p-1', '2026-06-01')));
    await store.commit(deciding('op-d1', '2026-06-02', 'p-1', 'rejected'));

    const again = await store.commit(deciding('op-d2', '2026-06-03', 'p-1', 'approved'));

    expect(again.ok ? null : again.error.code).toBe('already_exists');
    expect((await auditEntries(store, 'proposal', 'p-1')).map((entry) => entry.action)).toEqual([
      'proposal.recorded',
      'proposal.rejected',
    ]);
  });
  refuses('P4: deciding a proposal that does not exist returns not_found', 'not_found', () =>
    deciding('op-p4', '2026-06-01', 'p-missing', 'approved'),
  );
  refuses('P5: a proposal for a fact that does not exist returns not_found', 'not_found', () =>
    proposing(proposal('p-5', '2026-06-01', { storedFactId: 'pg-missing' })),
  );
  test('P7: purging the source of a proposal replaces the statement and value of its new fact with the marker', async () => {
    await store.commit(proposing(proposal('p-1', '2026-06-01')));

    const purged = await store.commit(
      changeSet('op-p7', '2026-06-02', [{ kind: 'purge_content', targetKind: 'source', targetId: 's-p-1' }], {
        operation: 'purge',
        trigger: 'person',
        reasonCode: 'erasure_requested',
      }),
    );

    expect(purged.ok).toBe(true);
    const listed = await store.listPendingProposals({ namespace: NAMESPACE, access: null });
    expect(listed.ok && listed.value.map((pending) => pending.proposal.newFact?.fact)).toMatchObject([
      { statement: '[purged]', object: { kind: 'value', value: '[purged]' } },
    ]);
  });
  test('P8: a retraction and an end with nothing after it are returned as recorded, with no new fact', async () => {
    const retraction = proposal('p-1', '2026-06-01', { supersession: { kind: 'retraction' }, newFact: null });
    const end = proposal('p-2', '2026-06-02', {
      supersession: { kind: 'succession', changedAt: at('2026-05-20') },
      newFact: null,
    });

    const results = [await store.commit(proposing(retraction)), await store.commit(proposing(end))];
    const listed = await store.listPendingProposals({ namespace: NAMESPACE, access: null });

    expect(results.map((result) => result.ok)).toEqual([true, true]);
    expect(listed.ok && listed.value.map((pending) => pending.proposal)).toEqual([retraction, end]);
  });
  test('P9: purging the source of a proposal with no new fact leaves the proposal as it was', async () => {
    const retraction = proposal('p-1', '2026-06-01', { supersession: { kind: 'retraction' }, newFact: null });
    await store.commit(proposing(retraction));

    const purged = await store.commit(
      changeSet('op-p9', '2026-06-02', [{ kind: 'purge_content', targetKind: 'source', targetId: 's-p-1' }], {
        operation: 'purge',
        trigger: 'person',
        reasonCode: 'erasure_requested',
      }),
    );

    expect(purged.ok).toBe(true);
    const listed = await store.listPendingProposals({ namespace: NAMESPACE, access: null });
    expect(listed.ok && listed.value.map((pending) => pending.proposal)).toEqual([retraction]);
  });
  test('P10: listProposalsOfFact returns every proposal of one fact, decided ones too, oldest first, and none of another fact or namespace', async () => {
    const pending = proposal('p-2', '2026-06-02');
    const rejected = proposal('p-1', '2026-06-01');
    const ofAnotherFact = proposal('p-3', '2026-06-01', { storedFactId: 'pg14' });
    await store.commit(proposing(pending));
    await store.commit(proposing(rejected));
    await store.commit(proposing(ofAnotherFact));
    await store.commit(deciding('op-d1', '2026-06-03', 'p-1', 'rejected'));

    const listed = await store.listProposalsOfFact({ namespace: NAMESPACE, factId: 'pg16' });
    const elsewhere = await store.listProposalsOfFact({ namespace: 'repo:nowhere', factId: 'pg16' });

    expect(listed.ok && listed.value.map((found) => [found.id, found.state])).toEqual([
      ['p-1', 'rejected'],
      ['p-2', 'pending'],
    ]);
    expect(elsewhere.ok && elsewhere.value).toEqual([]);
  });
  // --- Callers (FL-106, ADR 0030) ---
  const DIGEST_A = 'a'.repeat(64);
  const DIGEST_B = 'b'.repeat(64);
  const caller = (id: string, fields: Partial<Caller> = {}): Caller => ({
    id,
    namespace: NAMESPACE,
    name: `Invented clinician ${id}`,
    accessLabels: ['ward:cardiology'],
    canApprove: false,
    createdAt: at('2026-06-01'),
    revokedAt: null,
    ...fields,
  });
  const token = (
    id: string,
    callerId: string,
    digest: string,
    fields: Partial<CallerToken> = {},
  ): CallerToken => ({
    id,
    callerId,
    namespace: NAMESPACE,
    digest,
    createdAt: at('2026-06-01'),
    revokedAt: null,
    ...fields,
  });

  test('I1: a caller created with a token is found by its digest, and no caller by another digest', async () => {
    const created = await store.createCaller({ caller: caller('c-1'), token: token('t-1', 'c-1', DIGEST_A) });

    const found = await store.findCallerByTokenDigest({ namespace: NAMESPACE, digest: DIGEST_A });
    const other = await store.findCallerByTokenDigest({ namespace: NAMESPACE, digest: DIGEST_B });
    expect(created.ok).toBe(true);
    expect(found.ok && found.value).toEqual(caller('c-1'));
    expect(other.ok && other.value).toBeNull();
  });

  const createWithTwoTokens = async () => {
    const created = await store.createCaller({ caller: caller('c-1'), token: token('t-1', 'c-1', DIGEST_A) });
    const added = await store.addCallerToken(token('t-2', 'c-1', DIGEST_B, { createdAt: at('2026-06-02') }));
    if (!created.ok || !added.ok) throw new Error('The caller could not be created.');
  };
  const findBy = async (digest: string, namespace = NAMESPACE) => {
    const found = await store.findCallerByTokenDigest({ namespace, digest });
    if (!found.ok) throw new Error(found.error.message);
    return found.value?.id ?? null;
  };

  test('I2: a revoked token no longer finds its caller, and the other token of the caller still does', async () => {
    await createWithTwoTokens();

    const revoked = await store.revokeCallerToken({
      namespace: NAMESPACE,
      tokenId: 't-1',
      revokedAt: at('2026-06-03'),
    });

    expect(revoked.ok).toBe(true);
    expect([await findBy(DIGEST_A), await findBy(DIGEST_B)]).toEqual([null, 'c-1']);
  });
  test('I3: a revoked caller is found by none of its tokens', async () => {
    await createWithTwoTokens();

    const revoked = await store.revokeCaller({
      namespace: NAMESPACE,
      callerId: 'c-1',
      revokedAt: at('2026-06-03'),
    });

    expect(revoked.ok).toBe(true);
    expect([await findBy(DIGEST_A), await findBy(DIGEST_B)]).toEqual([null, null]);
  });
  test('I4: a token whose digest is already recorded returns already_exists and changes nothing', async () => {
    await createWithTwoTokens();

    const again = await store.createCaller({ caller: caller('c-2'), token: token('t-3', 'c-2', DIGEST_A) });

    expect(again.ok ? null : again.error.code).toBe('already_exists');
    expect(await findBy(DIGEST_A)).toBe('c-1');
  });
  test('I5: a caller is found in its own namespace only', async () => {
    await createWithTwoTokens();

    expect(await findBy(DIGEST_A, 'repo:other')).toBeNull();
  });
  test('I6: revoking a caller or a token twice returns already_invalidated, and an unknown one not_found', async () => {
    await createWithTwoTokens();
    await store.revokeCaller({ namespace: NAMESPACE, callerId: 'c-1', revokedAt: at('2026-06-03') });
    await store.revokeCallerToken({ namespace: NAMESPACE, tokenId: 't-1', revokedAt: at('2026-06-03') });

    const results = [
      await store.revokeCaller({ namespace: NAMESPACE, callerId: 'c-1', revokedAt: at('2026-06-04') }),
      await store.revokeCallerToken({ namespace: NAMESPACE, tokenId: 't-1', revokedAt: at('2026-06-04') }),
      await store.revokeCaller({ namespace: NAMESPACE, callerId: 'c-missing', revokedAt: at('2026-06-04') }),
      await store.addCallerToken(token('t-9', 'c-1', 'c'.repeat(64))),
    ];

    expect(results.map((result) => (result.ok ? null : result.error.code))).toEqual([
      'already_invalidated',
      'already_invalidated',
      'not_found',
      'already_invalidated',
    ]);
  });

  test('I8: a caller created as an approver is an approver by its digest and in the list (ADR 0042)', async () => {
    const approver = caller('c-1', { canApprove: true });
    const created = await store.createCaller({ caller: approver, token: token('t-1', 'c-1', DIGEST_A) });
    const other = await store.createCaller({ caller: caller('c-2'), token: token('t-2', 'c-2', DIGEST_B) });
    if (!created.ok || !other.ok) throw new Error('The callers could not be created.');

    const found = await store.findCallerByTokenDigest({ namespace: NAMESPACE, digest: DIGEST_A });
    const listed = await store.listCallers({ namespace: NAMESPACE });

    expect(found.ok && found.value).toEqual(approver);
    expect(listed.ok && listed.value.map((entry) => [entry.caller.id, entry.caller.canApprove])).toEqual([
      ['c-1', true],
      ['c-2', false],
    ]);
  });

  test('I7: listing callers gives each with its tokens by identifier and dates, and no digest', async () => {
    await createWithTwoTokens();
    await store.revokeCallerToken({ namespace: NAMESPACE, tokenId: 't-1', revokedAt: at('2026-06-03') });

    const listed = await store.listCallers({ namespace: NAMESPACE });
    const elsewhere = await store.listCallers({ namespace: 'repo:other' });

    expect(listed.ok && listed.value).toEqual([
      {
        caller: caller('c-1'),
        tokens: [
          { id: 't-1', createdAt: at('2026-06-01'), revokedAt: at('2026-06-03') },
          { id: 't-2', createdAt: at('2026-06-02'), revokedAt: null },
        ],
      },
    ]);
    expect(elsewhere.ok && elsewhere.value).toEqual([]);
  });

  // --- Access labels on sources (FL-108, ADR 0031) ---
  test('B1: a source recorded with an access label is read back with it, and one without has none', async () => {
    const committed = await store.commit(
      changeSet('op-b', '2026-06-01', [
        {
          kind: 'record_source',
          source: { ...source('s-ward', '2026-06-01', 'A ward note.'), accessLabel: 'ward:a' },
        },
        recordFact(fact('ward-fact', 'ward_note', 'A'), {
          sourceIds: ['s-ward', 's-1'],
          singleValued: false,
        }),
      ]),
    );

    const found = await store.getFact({ namespace: NAMESPACE, factId: 'ward-fact', access: null });
    const labels = found.ok ? found.value?.sources.map((kept) => [kept.id, kept.accessLabel]) : null;

    expect(committed.ok).toBe(true);
    expect(labels?.sort()).toEqual([
      ['s-1', null],
      ['s-ward', 'ward:a'],
    ]);
  });

  // A fact taken only from a ward A record, and one that an open record states too.
  const recordWardFacts = async (): Promise<void> => {
    const committed = await store.commit(
      changeSet('op-ward', '2026-06-01', [
        {
          kind: 'record_source',
          source: { ...source('s-ward-a', '2026-06-01', 'A ward A note.'), accessLabel: 'ward:a' },
        },
        recordFact(fact('only-a', 'ward_note', 'alpha', { statement: 'Wardnote alpha' }), {
          sourceIds: ['s-ward-a'],
          singleValued: false,
          embedding: new Float32Array([0, 0, 1, 0]),
        }),
        recordFact(fact('a-and-open', 'ward_note', 'beta', { statement: 'Wardnote beta' }), {
          sourceIds: ['s-ward-a', 's-1'],
          singleValued: false,
          embedding: new Float32Array([0, 0, 0.9, 0.1]),
        }),
      ]),
    );
    if (!committed.ok) throw new Error(committed.error.message);
  };
  const currentTime: TimeFilter = { validAt: NOW, knownAt: NOW };
  /** The facts each read gives a reader with this access, by read. */
  const visibleIds = async (access: readonly string[] | null, limit = 10) => {
    const byVector = await store.searchFactsByVector({
      namespace: NAMESPACE,
      vector: new Float32Array([0, 0, 1, 0]),
      time: currentTime,
      limit,
      access,
    });
    const byKeyword = await store.searchFactsByKeyword({
      namespace: NAMESPACE,
      text: 'Wardnote',
      time: currentTime,
      limit,
      access,
    });
    const ids = (found: Awaited<ReturnType<MemoryStore['getFact']>>) =>
      found.ok && found.value ? [found.value.fact.id] : [];
    if (!byVector.ok || !byKeyword.ok) throw new Error('A lane failed.');
    return {
      vector: byVector.value
        .map((found) => found.fact.id)
        .filter((id) => id === 'only-a' || id === 'a-and-open'),
      keyword: byKeyword.value.map((found) => found.fact.id),
      listed: (await listFactIds(store, 'all', { predicate: 'ward_note', access })).sort(),
      byId: [
        ...ids(await store.getFact({ namespace: NAMESPACE, factId: 'only-a', access })),
        ...ids(await store.getFact({ namespace: NAMESPACE, factId: 'a-and-open', access })),
      ],
    };
  };

  test('B2: a fact taken only from a labelled source is left out of every read for a caller without the label', async () => {
    await recordWardFacts();

    const withoutLabels = await visibleIds([]);
    const withAnotherLabel = await visibleIds(['ward:b']);

    for (const visible of [withoutLabels, withAnotherLabel]) {
      expect(visible).toEqual({
        vector: ['a-and-open'],
        keyword: ['a-and-open'],
        listed: ['a-and-open'],
        byId: ['a-and-open'],
      });
    }
  });

  test("B3: a caller with the label of one of a fact's sources reads it from every read", async () => {
    await recordWardFacts();

    const visible = await visibleIds(['ward:b', 'ward:a']);

    expect(visible.vector).toEqual(['only-a', 'a-and-open']);
    expect(visible.keyword.sort()).toEqual(['a-and-open', 'only-a']);
    expect(visible.listed).toEqual(['a-and-open', 'only-a']);
    expect(visible.byId).toEqual(['only-a', 'a-and-open']);
  });

  test('B4: a read with no caller has no access filter and reads every fact', async () => {
    await recordWardFacts();

    const visible = await visibleIds(null);

    expect(visible.vector).toEqual(['only-a', 'a-and-open']);
    expect(visible.listed).toEqual(['a-and-open', 'only-a']);
    expect(visible.byId).toEqual(['only-a', 'a-and-open']);
  });

  test('B5: a lane applies the access filter before its limit, so a hidden fact never takes a place', async () => {
    await recordWardFacts();

    const visible = await visibleIds([], 1);

    expect(visible.vector).toEqual(['a-and-open']);
    expect(visible.keyword).toEqual(['a-and-open']);
  });

  test('B6: a pending proposal is listed for a caller only when its stored fact and its own source are visible', async () => {
    await recordWardFacts();
    const onHiddenFact = proposal('p-hidden-fact', '2026-06-02', {
      storedFactId: 'only-a',
      newFact: {
        fact: {
          subjectEntityId: 'e-repo',
          predicate: 'ward_note',
          object: { kind: 'value', value: 'gamma' },
          statement: 'Wardnote gamma',
          confidence: 0.9,
          validFrom: null,
          validTo: null,
        },
        newEntities: [],
      },
    });
    const fromHiddenSource = proposal('p-hidden-source', '2026-06-03');
    const labelled = (set: ChangeSet): ChangeSet => ({
      ...set,
      changes: set.changes.map((change) =>
        change.kind === 'record_source'
          ? { ...change, source: { ...change.source, accessLabel: 'ward:a' } }
          : change,
      ),
    });
    expect((await store.commit(proposing(onHiddenFact))).ok).toBe(true);
    expect((await store.commit(labelled(proposing(fromHiddenSource)))).ok).toBe(true);
    const pendingFor = async (access: readonly string[] | null) => {
      const listed = await store.listPendingProposals({ namespace: NAMESPACE, access });
      if (!listed.ok) throw new Error(listed.error.message);
      return listed.value.map((pending) => pending.proposal.id);
    };

    expect(await pendingFor([])).toEqual([]);
    expect(await pendingFor(['ward:a'])).toEqual(['p-hidden-fact', 'p-hidden-source']);
    expect(await pendingFor(null)).toEqual(['p-hidden-fact', 'p-hidden-source']);
  });

  test('B7: a caller reads a visible fact with only the sources it may read, and a read with no caller with all', async () => {
    await recordWardFacts();
    const sourceIdsFor = async (access: readonly string[] | null) => {
      const byId = await store.getFact({ namespace: NAMESPACE, factId: 'a-and-open', access });
      const listed = await store.listFacts({
        namespace: NAMESPACE,
        subjectEntityId: null,
        predicate: 'ward_note',
        touchingEntityIds: null,
        supersededByFactId: null,
        time: 'all',
        limit: 10,
        access,
      });
      const byVector = await store.searchFactsByVector({
        namespace: NAMESPACE,
        vector: new Float32Array([0, 0, 1, 0]),
        time: currentTime,
        limit: 1,
        access,
      });
      if (!byId.ok || !listed.ok || !byVector.ok) throw new Error('A read failed.');
      const ids = (found: FactWithSources | undefined | null) => found?.sources.map((kept) => kept.id).sort();
      return [
        ids(byId.value),
        ids(listed.value.find((found) => found.fact.id === 'a-and-open')),
        ids(byVector.value.find((found) => found.fact.id === 'a-and-open')),
      ];
    };

    expect(await sourceIdsFor([])).toEqual([['s-1'], ['s-1'], ['s-1']]);
    expect(await sourceIdsFor(['ward:a'])).toEqual([['s-1', 's-ward-a'], ['s-1', 's-ward-a'], undefined]);
    expect(await sourceIdsFor(null)).toEqual([['s-1', 's-ward-a'], ['s-1', 's-ward-a'], undefined]);
  });

  // --- The read log (FL-109, ADR 0032) ---
  const read = (id: string, readAt: string, fields: Partial<ReadRecord> = {}): ReadRecord => ({
    id,
    namespace: NAMESPACE,
    callerId: 'c-1',
    readAt: at(readAt),
    kind: 'recall',
    outcome: 'ok',
    factIds: ['pg16'],
    ...fields,
  });
  const createCallerOne = async () => {
    const created = await store.createCaller({ caller: caller('c-1'), token: token('t-1', 'c-1', DIGEST_A) });
    if (!created.ok) throw new Error(created.error.message);
  };
  type ReadQuery = Parameters<MemoryStore['listReadRecords']>[0];
  const readIds = async (filters: Partial<ReadQuery> = {}) => {
    const listed = await store.listReadRecords({
      namespace: NAMESPACE,
      callerId: null,
      factId: null,
      readFrom: null,
      readUntil: null,
      limit: 100,
      ...filters,
    });
    if (!listed.ok) throw new Error(listed.error.message);
    return listed.value.map((record) => record.id);
  };

  test('J1: a read record is listed as it was recorded, newest first, in its namespace only', async () => {
    await createCallerOne();
    const older = read('r-1', '2026-06-01', { kind: 'fact_history', factIds: ['pg14', 'pg16'] });
    const refused = read('r-2', '2026-06-02', {
      callerId: null,
      kind: 'refused',
      outcome: 'unauthorized',
      factIds: [],
    });
    const failed = read('r-3', '2026-06-03', { kind: 'fact_history', outcome: 'not_found', factIds: [] });

    const results = [
      await store.recordRead(older),
      await store.recordRead(refused),
      await store.recordRead(failed),
    ];
    const listed = await store.listReadRecords({
      namespace: NAMESPACE,
      callerId: null,
      factId: null,
      readFrom: null,
      readUntil: null,
      limit: 10,
    });
    const elsewhere = await store.listReadRecords({
      namespace: 'repo:other',
      callerId: null,
      factId: null,
      readFrom: null,
      readUntil: null,
      limit: 10,
    });

    expect(results.map((result) => result.ok)).toEqual([true, true, true]);
    expect(listed.ok && listed.value).toEqual([failed, refused, older]);
    expect(elsewhere.ok && elsewhere.value).toEqual([]);
  });

  test('J2: read records are listed by caller, by a fact they returned, and by a half-open period of reading', async () => {
    await createCallerOne();
    const second = await store.createCaller({ caller: caller('c-2'), token: token('t-2', 'c-2', DIGEST_B) });
    expect(second.ok).toBe(true);
    for (const record of [
      read('r-1', '2026-06-01', { factIds: ['pg14'] }),
      read('r-2', '2026-06-02', { callerId: 'c-2', factIds: ['pg16', 'node22'] }),
      read('r-3', '2026-06-03', { factIds: ['node22'] }),
    ]) {
      expect((await store.recordRead(record)).ok).toBe(true);
    }

    expect(await readIds({ callerId: 'c-1' })).toEqual(['r-3', 'r-1']);
    expect(await readIds({ factId: 'node22' })).toEqual(['r-3', 'r-2']);
    expect(await readIds({ readFrom: at('2026-06-02'), readUntil: at('2026-06-03') })).toEqual(['r-2']);
    expect(await readIds({ limit: 1 })).toEqual(['r-3']);
  });

  test('J3: a record that breaks the rules of a read is refused with invalid_input, and nothing is recorded', async () => {
    await createCallerOne();
    const broken = [
      read('r-1', '2026-06-01', { callerId: null }),
      read('r-2', '2026-06-01', { kind: 'refused', outcome: 'unauthorized', factIds: [] }),
      read('r-3', '2026-06-01', {
        callerId: null,
        kind: 'refused',
        outcome: 'unauthorized',
        factIds: ['pg16'],
      }),
      malformed<ReadRecord>({ ...read('r-4', '2026-06-01'), outcome: 'fine' }),
    ];

    const codes = [];
    for (const record of broken) {
      const result = await store.recordRead(record);
      codes.push(result.ok ? null : result.error.code);
    }

    expect(codes).toEqual(['invalid_input', 'invalid_input', 'invalid_input', 'invalid_input']);
    expect(await readIds()).toEqual([]);
  });

  test('J4: a taken identifier gives already_exists, and a caller not in the namespace gives not_found', async () => {
    await createCallerOne();
    expect((await store.recordRead(read('r-1', '2026-06-01'))).ok).toBe(true);

    const again = await store.recordRead(read('r-1', '2026-06-02'));
    const unknown = await store.recordRead(read('r-2', '2026-06-02', { callerId: 'c-unknown' }));
    const elsewhere = await store.recordRead(read('r-3', '2026-06-02', { namespace: 'repo:other' }));

    expect([again, unknown, elsewhere].map((result) => (result.ok ? null : result.error.code))).toEqual([
      'already_exists',
      'not_found',
      'not_found',
    ]);
    expect(await readIds()).toEqual(['r-1']);
  });

  test('J5: listing read records refuses a limit below 1', async () => {
    const listed = await store.listReadRecords({
      namespace: NAMESPACE,
      callerId: null,
      factId: null,
      readFrom: null,
      readUntil: null,
      limit: 0,
    });

    expect(listed.ok ? null : listed.error.code).toBe('invalid_input');
  });

  // --- Annotations (FL-115, ADR 0036) ---
  const annotation = (id: string, factId: string, kind: Annotation['kind'], day: string): Annotation => ({
    id,
    namespace: NAMESPACE,
    factId,
    kind,
    sourceId: `s-${id}`,
    createdAt: at(day),
  });
  const annotating = (recorded: Annotation, text: string): ChangeSet =>
    changeSet(
      `op-${recorded.id}`,
      recorded.createdAt.slice(0, 10),
      [
        { kind: 'record_source', source: source(recorded.sourceId, recorded.createdAt.slice(0, 10), text) },
        { kind: 'record_annotation', annotation: recorded },
      ],
      { operation: 'annotation', reasonCode: 'annotated', explainedBySourceId: recorded.sourceId },
    );
  const annotationsOf = (found: FactWithSources | null | undefined) =>
    found?.annotations.map((linked) => [linked.annotation.id, linked.annotation.kind, linked.source.content]);

  test('D1: an annotation is returned with its fact and its text by every read that returns the fact', async () => {
    const request = annotation('a-1', 'pg16', 'amendment_request', '2026-06-01');
    const denial = annotation('a-2', 'pg16', 'amendment_denial', '2026-06-02');
    expect((await store.commit(annotating(request, 'Please correct the version.'))).ok).toBe(true);
    expect((await store.commit(annotating(denial, 'The record is right.'))).ok).toBe(true);
    expect((await store.commit(proposing(proposal('p-a', '2026-06-03')))).ok).toBe(true);
    const expected = [
      ['a-1', 'amendment_request', 'Please correct the version.'],
      ['a-2', 'amendment_denial', 'The record is right.'],
    ];
    const time = { validAt: NOW, knownAt: NOW };

    const byId = await store.getFact({ namespace: NAMESPACE, factId: 'pg16', access: null });
    const listed = await store.listFacts({
      namespace: NAMESPACE,
      subjectEntityId: null,
      predicate: DATABASE,
      touchingEntityIds: null,
      supersededByFactId: null,
      time,
      limit: 10,
      access: null,
    });
    const byVector = await store.searchFactsByVector({
      namespace: NAMESPACE,
      vector: new Float32Array([0.9, 0.1, 0, 0]),
      time,
      limit: 1,
      access: null,
    });
    const byKeyword = await store.searchFactsByKeyword({
      namespace: NAMESPACE,
      text: 'PostgreSQL 16',
      time,
      limit: 1,
      access: null,
    });
    const pending = await store.listPendingProposals({ namespace: NAMESPACE, access: null });
    const other = await store.getFact({ namespace: NAMESPACE, factId: 'node22', access: null });

    expect(annotationsOf(byId.ok ? byId.value : null)).toEqual(expected);
    expect(annotationsOf(listed.ok ? listed.value[0] : null)).toEqual(expected);
    expect(annotationsOf(byVector.ok ? byVector.value[0] : null)).toEqual(expected);
    expect(annotationsOf(byKeyword.ok ? byKeyword.value[0] : null)).toEqual(expected);
    expect(annotationsOf(pending.ok ? pending.value[0]?.storedFact : null)).toEqual(expected);
    expect(annotationsOf(other.ok ? other.value : null)).toEqual([]);
  });

  test('D2: an annotation of an unknown fact, with an unrecorded source, or with a taken identifier is refused', async () => {
    expect(
      (await store.commit(annotating(annotation('a-1', 'pg16', 'amendment_request', '2026-06-01'), 'A'))).ok,
    ).toBe(true);
    const unknownFact = annotating(annotation('a-2', 'f-unknown', 'amendment_request', '2026-06-01'), 'B');
    const noSource = changeSet('op-a-3', '2026-06-01', [
      { kind: 'record_annotation', annotation: annotation('a-3', 'pg16', 'amendment_request', '2026-06-01') },
    ]);
    const taken = annotating(
      { ...annotation('a-1', 'pg16', 'amendment_request', '2026-06-01'), sourceId: 's-a-1b' },
      'C',
    );

    expect([
      await commitCode(store, unknownFact),
      await commitCode(store, noSource),
      await commitCode(store, taken),
    ]).toEqual(['not_found', 'not_found', 'already_exists']);
  });

  test("D3: a purge of an annotation's source replaces its text and keeps the annotation", async () => {
    expect(
      (
        await store.commit(
          annotating(annotation('a-1', 'pg16', 'amendment_request', '2026-06-01'), 'Call me on 555-0100.'),
        )
      ).ok,
    ).toBe(true);
    let count = 0;
    const newId = (): string => {
      count += 1;
      return `purge-${count}`;
    };
    const purged = await purgeContent(
      { store, caller: null, now: () => at('2026-06-02'), newId },
      { namespace: NAMESPACE, trigger: 'person', reasonCode: 'erasure_requested', sourceId: 's-a-1' },
    );

    const found = await store.getFact({ namespace: NAMESPACE, factId: 'pg16', access: null });

    expect(purged.ok).toBe(true);
    expect(annotationsOf(found.ok ? found.value : null)).toEqual([['a-1', 'amendment_request', '[purged]']]);
  });

  test('D4: a caller who reads a fact reads its annotations, and an annotation never makes a hidden fact visible', async () => {
    await recordWardFacts();
    expect(
      (
        await store.commit(
          annotating(annotation('a-1', 'only-a', 'amendment_request', '2026-06-02'), 'Open text.'),
        )
      ).ok,
    ).toBe(true);

    const withoutLabel = await store.getFact({ namespace: NAMESPACE, factId: 'only-a', access: [] });
    const withLabel = await store.getFact({ namespace: NAMESPACE, factId: 'only-a', access: ['ward:a'] });

    expect(withoutLabel.ok && withoutLabel.value).toBe(null);
    expect(annotationsOf(withLabel.ok ? withLabel.value : null)).toEqual([
      ['a-1', 'amendment_request', 'Open text.'],
    ]);
  });

  test('D5: recording an annotation writes one audit entry on its fact, explained by its source', async () => {
    expect(
      (await store.commit(annotating(annotation('a-1', 'pg16', 'amendment_request', '2026-06-01'), 'A'))).ok,
    ).toBe(true);

    const entries = await auditEntries(store, 'fact', 'pg16');

    expect(
      entries
        .filter((entry) => entry.action === 'fact.annotated')
        .map(({ operation, reasonCode, sourceId, detail }) => ({ operation, reasonCode, sourceId, detail })),
    ).toEqual([
      {
        operation: 'annotation',
        reasonCode: 'annotated',
        sourceId: 's-a-1',
        detail: { annotationId: 'a-1' },
      },
    ]);
  });

  // --- Merge proposals (FL-117, ADR 0037) ---
  const createSecondRepository = async () => {
    const created = await store.commit(
      changeSet('op-e2', '2026-06-01', [
        { kind: 'create_entity', entity: entity('e-repo-2', 'example-two') },
        { kind: 'create_entity', entity: entity('e-repo-3', 'example-three') },
      ]),
    );
    if (!created.ok) throw new Error(created.error.message);
  };
  const mergeProposal = (id: string, day: string): EntityMergeProposal => ({
    id,
    namespace: NAMESPACE,
    fromEntityId: 'e-repo-2',
    intoEntityId: 'e-repo',
    reasonCode: 'same_entity',
    proposedAt: at(day),
    state: 'pending',
    decidedAt: null,
  });
  const proposingMerge = (proposed: EntityMergeProposal): ChangeSet =>
    changeSet(
      `op-${proposed.id}`,
      proposed.proposedAt.slice(0, 10),
      [{ kind: 'record_merge_proposal', proposal: proposed }],
      {
        operation: 'proposal',
        trigger: 'maintenance',
        reasonCode: 'same_entity',
      },
    );
  const decidingMerge = (
    operationId: string,
    day: string,
    proposalId: string,
    decision: 'approved' | 'rejected',
  ) =>
    changeSet(operationId, day, [{ kind: 'decide_merge_proposal', proposalId, decision }], {
      operation: 'proposal',
      trigger: 'person',
      reasonCode: 'requested',
    });
  const mergeProposals = async () => {
    const listed = await store.listEntityMergeProposals({ namespace: NAMESPACE });
    if (!listed.ok) throw new Error(listed.error.message);
    return listed.value;
  };

  test('F1: a merge proposal is recorded pending, listed oldest first in its namespace, and merges nothing', async () => {
    await createSecondRepository();
    const second = { ...mergeProposal('mp-2', '2026-06-03'), fromEntityId: 'e-repo-3' };
    const first = mergeProposal('mp-1', '2026-06-02');

    const results = [await store.commit(proposingMerge(second)), await store.commit(proposingMerge(first))];
    const merges = await store.listEntityMerges({ namespace: NAMESPACE });
    const elsewhere = await store.listEntityMergeProposals({ namespace: 'repo:other' });

    expect(results.map((result) => result.ok)).toEqual([true, true]);
    expect(await mergeProposals()).toEqual([first, second]);
    expect(merges.ok && merges.value).toEqual([]);
    expect(elsewhere.ok && elsewhere.value).toEqual([]);
  });

  test('F2: a merge proposal is decided once, and a second decision or an unknown one is refused', async () => {
    await createSecondRepository();
    expect((await store.commit(proposingMerge(mergeProposal('mp-1', '2026-06-02')))).ok).toBe(true);

    const rejected = await store.commit(decidingMerge('op-d1', '2026-06-03', 'mp-1', 'rejected'));
    const again = await commitCode(store, decidingMerge('op-d2', '2026-06-04', 'mp-1', 'approved'));
    const unknown = await commitCode(store, decidingMerge('op-d3', '2026-06-04', 'mp-unknown', 'approved'));

    expect(rejected.ok).toBe(true);
    expect([again, unknown]).toEqual(['already_exists', 'not_found']);
    expect((await mergeProposals()).map(({ state, decidedAt }) => [state, decidedAt])).toEqual([
      ['rejected', at('2026-06-03')],
    ]);
  });

  test('F3: a merge proposal naming an unknown entity, or with a taken identifier, is refused', async () => {
    await createSecondRepository();
    expect((await store.commit(proposingMerge(mergeProposal('mp-1', '2026-06-02')))).ok).toBe(true);

    const unknownEntity = await commitCode(
      store,
      proposingMerge({ ...mergeProposal('mp-2', '2026-06-02'), fromEntityId: 'e-unknown' }),
    );
    const taken = await commitCode(store, proposingMerge(mergeProposal('mp-1', '2026-06-03')));

    expect([unknownEntity, taken]).toEqual(['not_found', 'already_exists']);
  });

  test('F5: a second merge proposal for the same pair, either way round and whatever its state, is refused', async () => {
    await createSecondRepository();
    expect((await store.commit(proposingMerge(mergeProposal('mp-1', '2026-06-02')))).ok).toBe(true);
    expect((await store.commit(decidingMerge('op-d1', '2026-06-03', 'mp-1', 'rejected'))).ok).toBe(true);

    const same = await commitCode(store, proposingMerge(mergeProposal('mp-2', '2026-06-04')));
    const reversed = await commitCode(
      store,
      proposingMerge({
        ...mergeProposal('mp-3', '2026-06-04'),
        fromEntityId: 'e-repo',
        intoEntityId: 'e-repo-2',
      }),
    );

    expect([same, reversed]).toEqual(['already_exists', 'already_exists']);
    expect((await mergeProposals()).map(({ id }) => id)).toEqual(['mp-1']);
  });

  test('F4: approving a merge proposal and merging the pair in one commit does both, or neither', async () => {
    await createSecondRepository();
    expect((await store.commit(proposingMerge(mergeProposal('mp-1', '2026-06-02')))).ok).toBe(true);
    const merge = (id: string, into: string) => ({
      kind: 'merge_entities' as const,
      merge: {
        id,
        namespace: NAMESPACE,
        fromEntityId: 'e-repo-2',
        intoEntityId: into,
        mergedAt: at('2026-06-03'),
        undoneAt: null,
      },
      singleValuedPredicates: [DATABASE, NODE],
    });
    const decision = {
      kind: 'decide_merge_proposal' as const,
      proposalId: 'mp-1',
      decision: 'approved' as const,
    };

    const refused = await commitCode(
      store,
      changeSet('op-bad', '2026-06-03', [merge('m-bad', 'e-unknown'), decision], {
        operation: 'merge',
        trigger: 'person',
        reasonCode: 'same_entity',
      }),
    );
    const stillPending = (await mergeProposals()).map(({ state }) => state);
    const approved = await store.commit(
      changeSet('op-ok', '2026-06-03', [merge('m-1', 'e-repo'), decision], {
        operation: 'merge',
        trigger: 'person',
        reasonCode: 'same_entity',
      }),
    );
    const merges = await store.listEntityMerges({ namespace: NAMESPACE });

    expect(refused).not.toBe(null);
    expect(stillPending).toEqual(['pending']);
    expect(approved.ok).toBe(true);
    expect((await mergeProposals()).map(({ state }) => state)).toEqual(['approved']);
    expect(merges.ok && merges.value.map((made) => made.id)).toEqual(['m-1']);
  });

  // --- A unit beside a value (FL-099, ADR 0028) ---
  const measured = fact('hba1c-1', 'measured_as', '6.8', {
    object: { kind: 'value', value: '6.8', unit: '%' },
    statement: 'The example measurement was 6.8 %',
  });
  const recordMeasured = () =>
    store.commit(
      changeSet('op-v', '2026-06-01', [
        { kind: 'record_source', source: source('s-v', '2026-06-01', 'A result of 6.8 %.') },
        recordFact(measured, { sourceIds: ['s-v'], singleValued: false }),
      ]),
    );

  test('V1: a value fact recorded with a unit is read back with it, and one without has no unit', async () => {
    expect((await recordMeasured()).ok).toBe(true);

    const found = await store.getFact({ namespace: NAMESPACE, factId: 'hba1c-1', access: null });
    const plain = await store.getFact({ namespace: NAMESPACE, factId: 'pg14', access: null });
    expect(found.ok && found.value?.fact.object).toEqual({ kind: 'value', value: '6.8', unit: '%' });
    expect(plain.ok && plain.value?.fact.object).toEqual({ kind: 'value', value: 'PostgreSQL 14' });
  });
  test('V2: purging a value fact clears its unit with its value', async () => {
    await recordMeasured();

    const purged = await store.commit(
      changeSet('op-v2', '2026-06-02', [{ kind: 'purge_content', targetKind: 'fact', targetId: 'hba1c-1' }], {
        operation: 'purge',
        trigger: 'person',
        reasonCode: 'erasure_requested',
      }),
    );

    expect(purged.ok).toBe(true);
    const found = await store.getFact({ namespace: NAMESPACE, factId: 'hba1c-1', access: null });
    expect(found.ok && found.value?.fact.object).toEqual({ kind: 'value', value: '[purged]' });
  });
  test('P6: deciding a proposal before the time it was proposed returns invalid_input and leaves it pending', async () => {
    await store.commit(proposing(proposal('p-1', '2026-06-05')));

    const early = await store.commit(deciding('op-d1', '2026-06-01', 'p-1', 'approved'));

    expect(early.ok ? null : early.error.code).toBe('invalid_input');
    expect(await pendingIds()).toEqual(['p-1']);
  });

  // --- Archived facts in the lanes, and unused facts (FL-073) ---
  const archivePg16 = async () => {
    const archived = await store.commit(changeSet('op-y', '2026-06-01', [archive('pg16')], archiving));
    if (!archived.ok) throw new Error(archived.error.message);
  };
  const now = { validAt: NOW, knownAt: NOW };
  const laneIds = async (excludeArchived: boolean, limit = 10) => {
    const byKeyword = await store.searchFactsByKeyword({
      namespace: NAMESPACE,
      text: 'postgresql',
      time: now,
      limit,
      excludeArchived,
      access: null,
    });
    const byVector = await store.searchFactsByVector({
      namespace: NAMESPACE,
      vector: new Float32Array([1, 0, 0, 0]),
      time: now,
      limit,
      excludeArchived,
      access: null,
    });
    const touching = await store.listFacts({
      namespace: NAMESPACE,
      subjectEntityId: null,
      predicate: null,
      touchingEntityIds: ['e-repo'],
      supersededByFactId: null,
      time: now,
      limit,
      excludeArchived,
      access: null,
    });
    if (!byKeyword.ok || !byVector.ok || !touching.ok) throw new Error('A lane failed.');
    return [byKeyword.value, byVector.value, touching.value].map((list) =>
      list.map((found) => found.fact.id).sort(),
    );
  };

  test('Y1: as of now, known at now, the lanes leave out an archived fact when asked to and return it otherwise, and getFact and listFacts by subject return it', async () => {
    await archivePg16();

    expect(await laneIds(true)).toEqual([[], ['node22'], ['node22']]);
    expect(await laneIds(false)).toEqual([['pg16'], ['node22', 'pg16'], ['node22', 'pg16']]);
    expect(await archivedAtOf('pg16')).toBe(at('2026-06-01'));
    expect(await listFactIds(store, now, { subjectEntityId: 'e-repo', predicate: DATABASE })).toEqual([
      'pg16',
    ]);
  });
  test('Y2: with a limit of 1, the vector lane returns a fact that is not archived although an archived one is nearer: the filter runs before the limit', async () => {
    await archivePg16();

    const found = await store.searchFactsByVector({
      namespace: NAMESPACE,
      vector: new Float32Array([1, 0, 0, 0]),
      time: now,
      limit: 1,
      excludeArchived: true,
      access: null,
    });

    expect(found.ok && found.value.map((result) => result.fact.id)).toEqual(['node22']);
  });
  test('Y3: listUnusedFacts returns current facts not recalled since the date, and none until usage tracking began by then', async () => {
    const unused = async (unusedSince: string) => {
      const listed = await store.listUnusedFacts({
        namespace: NAMESPACE,
        currentAt: NOW,
        unusedSince: at(unusedSince),
        limit: 10,
      });
      if (!listed.ok) throw new Error(listed.error.message);
      return listed.value.map((found) => found.fact.id);
    };
    const beforeTracking = await unused('2026-07-01');
    await store.recordFactUsage({
      namespace: NAMESPACE,
      factIds: ['pg14-ended'],
      recalledAt: at('2026-06-01'),
    });
    await store.recordFactUsage({ namespace: NAMESPACE, factIds: ['node22'], recalledAt: at('2026-08-01') });

    const afterTracking = await unused('2026-07-01');
    const sinceBeforeTracking = await unused('2026-05-15');
    await archivePg16();

    expect(beforeTracking).toEqual([]);
    expect(afterTracking).toEqual(['pg16']);
    expect(sinceBeforeTracking).toEqual([]);
    expect(await unused('2026-07-01')).toEqual([]);
  });

  // --- Stale and orphaned facts (FL-049) ---
  // At NOW the current facts are pg16, recorded 2026-04-02, and node22, recorded 2026-05-01.
  // pg14-ended is live but ended; pg14 and node20 are invalidated.
  const verifyOn = async (id: string, factId: string, outcome: FactVerification['outcome'], day: string) => {
    const result = await store.commit(
      changeSet(`op-${id}`, day, [verify(factId, { id, outcome, verifiedAt: at(day) })], verifying),
    );
    if (!result.ok) throw new Error(result.error.message);
  };
  const stale = async (notVerifiedSince: string, confidenceBelow: number | null = null, limit = 10) => {
    const listed = await store.listStaleFacts({
      namespace: NAMESPACE,
      currentAt: NOW,
      notVerifiedSince: at(notVerifiedSince),
      confidenceBelow,
      limit,
    });
    if (!listed.ok) throw new Error(listed.error.message);
    return listed.value.map((found) => found.fact.id);
  };
  const orphaned = async (limit = 10) => {
    const listed = await store.listOrphanedFacts({ namespace: NAMESPACE, limit });
    if (!listed.ok) throw new Error(listed.error.message);
    return listed.value.map((found) => found.fact.id);
  };

  test('L1: as of now, known at now, the stale list puts the fact verified long ago before the one never verified, and leaves out the one verified recently', async () => {
    await verifyOn('vr-long-ago', 'pg16', 'confirmed', '2026-04-10');
    await verifyOn('vr-recent', 'node22', 'confirmed', '2026-11-01');
    const recorded = await store.commit(
      changeSet('op-redis', '2026-06-01', [
        recordFact(fact('redis', 'uses_cache', 'Redis', { createdAt: at('2026-06-01') }), {
          singleValued: false,
          embedding: new Float32Array([0, 0, 1, 0]),
        }),
      ]),
    );
    if (!recorded.ok) throw new Error(recorded.error.message);

    expect(await stale('2026-10-01')).toEqual(['pg16', 'redis']);
  });
  test('L2: as of now, known at now, the stale list leaves out the ended fact and the invalidated facts', async () => {
    expect(await stale('2026-11-13')).toEqual(['pg16', 'node22']);
  });
  test('L3: with confidenceBelow, the stale list adds a recently verified fact whose confidence was adjusted below it', async () => {
    await verifyOn('vr-recent', 'node22', 'confirmed', '2026-11-01');
    const lowered = await store.commit(
      changeSet(
        'op-lower',
        '2026-11-02',
        [{ kind: 'adjust_confidence', factId: 'node22', confidence: 0.3 }],
        {
          operation: 'confidence_adjustment',
        },
      ),
    );
    if (!lowered.ok) throw new Error(lowered.error.message);

    expect(await stale('2026-10-01')).toEqual(['pg16']);
    expect(await stale('2026-10-01', 0.5)).toEqual(['pg16', 'node22']);
    expect(await stale('2026-10-01', 0.3)).toEqual(['pg16']);
  });
  test('L4: the orphaned list returns a fact whose latest verification found the source missing until a later one confirms it, and a fact whose only source was purged', async () => {
    expect(await orphaned()).toEqual([]);

    await verifyOn('vr-missing', 'pg16', 'source_missing', '2026-06-01');
    const afterMissing = await orphaned();
    await verifyOn('vr-found', 'pg16', 'confirmed', '2026-06-02');
    const afterConfirmed = await orphaned();
    const purged = await store.commit(
      changeSet(
        'op-purge-s3',
        '2026-06-03',
        [{ kind: 'purge_content', targetKind: 'source', targetId: 's-3' }],
        {
          operation: 'purge',
          trigger: 'person',
          reasonCode: 'erasure_requested',
        },
      ),
    );
    if (!purged.ok) throw new Error(purged.error.message);

    expect(afterMissing).toEqual(['pg16']);
    expect(afterConfirmed).toEqual([]);
    expect(await orphaned()).toEqual(['node22']);
  });
  test('L5: of two verifications at the same time, the one recorded later is the latest', async () => {
    await verifyOn('vr-a', 'pg16', 'confirmed', '2026-06-01');
    await verifyOn('vr-b', 'pg16', 'source_missing', '2026-06-01');
    await verifyOn('vr-c', 'node22', 'source_missing', '2026-06-01');
    await verifyOn('vr-d', 'node22', 'confirmed', '2026-06-01');

    expect(await orphaned()).toEqual(['pg16']);
  });
  test('L6: both lists respect the limit, and refuse a limit below 1 with invalid_input', async () => {
    await verifyOn('vr-1', 'pg16', 'source_missing', '2026-06-01');
    await verifyOn('vr-2', 'node22', 'source_missing', '2026-06-01');

    expect(await stale('2026-11-13', null, 1)).toEqual(['pg16']);
    expect(await orphaned(1)).toEqual(['pg16']);
    const staleRefused = await store.listStaleFacts({
      namespace: NAMESPACE,
      currentAt: NOW,
      notVerifiedSince: NOW,
      confidenceBelow: null,
      limit: 0,
    });
    const orphanedRefused = await store.listOrphanedFacts({ namespace: NAMESPACE, limit: 0 });
    expect([staleRefused, orphanedRefused].map((result) => (result.ok ? null : result.error.code))).toEqual([
      'invalid_input',
      'invalid_input',
    ]);
  });
  test('L7: the stale list is empty when every current fact was verified or recorded since the date', async () => {
    expect(await stale('2026-04-01')).toEqual([]);
  });

  // --- Purge (FL-061) ---
  // k-1 recorded from s-key, whose text and locator hold the marker; k-1 ended as k-1e with
  // the note s-rotated; k-1e corrected by k-2 from s-fix, which quotes the marker. The
  // fixture's facts and sources are the unrelated ones.
  const MARKER = 'ZEBRA7731';
  const DEPLOY_KEY = 'has_deploy_key';
  const keySource = (id: string, day: string, content: string, contentHash: string | null): Change => ({
    kind: 'record_source',
    source: {
      ...source(id, day, content),
      contentHash,
      locator: id === 's-key' ? `notes/${MARKER}.md` : null,
    },
  });
  const keyFact = (id: string, value: string, day: string, validTo: string | null) =>
    fact(id, DEPLOY_KEY, value, {
      statement: `The deploy key is ${value}`,
      createdAt: at(day),
      validTo: validTo === null ? null : at(validTo),
    });
  const buildSecret = async (): Promise<void> => {
    const commits = [
      changeSet('op-key-1', '2026-05-01', [
        keySource('s-key', '2026-05-01', `The deploy key is ${MARKER}.`, 'h-key'),
        recordFact(keyFact('k-1', MARKER, '2026-05-01', null), {
          sourceIds: ['s-key'],
          embedding: new Float32Array([0, 0, 0, 1]),
        }),
      ]),
      changeSet(
        'op-key-2',
        '2026-05-10',
        [
          keySource('s-rotated', '2026-05-10', 'The key was rotated on 1 May.', null),
          recordFact(keyFact('k-1e', MARKER, '2026-05-10', '2026-05-01'), {
            sourceIds: ['s-key', 's-rotated'],
            embedding: { copyFromFactId: 'k-1' },
          }),
          { kind: 'invalidate_fact', factId: 'k-1', supersededByFactId: 'k-1e' },
        ],
        { operation: 'revision', reasonCode: 'reported_ended', explainedBySourceId: 's-rotated' },
      ),
      changeSet(
        'op-key-3',
        '2026-05-20',
        [
          keySource('s-fix', '2026-05-20', `Correction: it was never ${MARKER}; it is KEY-B.`, 'h-fix'),
          recordFact(keyFact('k-2', 'KEY-B', '2026-05-20', '2026-05-01'), {
            sourceIds: ['s-fix'],
            embedding: new Float32Array([0, 0, 1, 1]),
          }),
          { kind: 'invalidate_fact', factId: 'k-1e', supersededByFactId: 'k-2' },
        ],
        { operation: 'correction', reasonCode: 'reported_wrong', explainedBySourceId: 's-fix' },
      ),
    ];
    for (const commit of commits) {
      const result = await store.commit(commit);
      if (!result.ok) throw new Error(result.error.message);
    }
  };
  const purgeKey = (date = '2026-06-01', namespace = NAMESPACE) => {
    let count = 0;
    const newId = (): string => {
      count += 1;
      return `purge-${date}-${count}`;
    };
    return purgeContent(
      { store, caller: null, now: () => at(date), newId },
      { namespace, trigger: 'person', reasonCode: 'secret_stored', sourceId: 's-key' },
    );
  };
  const FACT_IDS = ['k-1', 'k-1e', 'k-2', 'pg14', 'pg14-ended', 'pg16', 'node20', 'node22'];
  const SOURCE_IDS = ['s-key', 's-rotated', 's-fix', 's-1', 's-2', 's-3'];
  /** Every read method of the store, called for every identifier the case involves. */
  const readEverything = async (): Promise<unknown[]> => {
    const now = { validAt: NOW, knownAt: NOW };
    const results: unknown[] = [];
    for (const factId of FACT_IDS) {
      results.push(await store.getFact({ namespace: NAMESPACE, factId, access: null }));
      results.push(
        await store.listAuditEntries({ namespace: NAMESPACE, targetKind: 'fact', targetId: factId }),
      );
      results.push(await store.listFeedback({ namespace: NAMESPACE, factId }));
      for (const time of ['all', 'live', now] as const) {
        results.push(
          await store.listFacts({
            namespace: NAMESPACE,
            subjectEntityId: null,
            predicate: null,
            touchingEntityIds: null,
            supersededByFactId: factId,
            time,
            limit: 100,
            access: null,
          }),
        );
      }
    }
    for (const sourceId of SOURCE_IDS) {
      results.push(await store.getSource({ namespace: NAMESPACE, sourceId }));
      results.push(
        await store.listAuditEntries({ namespace: NAMESPACE, targetKind: 'source', targetId: sourceId }),
      );
    }
    for (const time of [
      'all',
      'live',
      now,
      { validAt: at('2026-04-01'), knownAt: at('2026-05-15') },
    ] as const) {
      results.push(await listFactIds(store, time));
      results.push(
        await store.listFacts({
          namespace: NAMESPACE,
          subjectEntityId: 'e-repo',
          predicate: DEPLOY_KEY,
          touchingEntityIds: ['e-repo'],
          supersededByFactId: null,
          time,
          limit: 100,
          access: null,
        }),
      );
    }
    results.push(await store.findEntities({ namespace: NAMESPACE, name: 'example', type: null }));
    results.push(await store.listFactsOfSources({ namespace: NAMESPACE, sourceIds: SOURCE_IDS }));
    results.push(await store.findSourcesByContentHash({ namespace: NAMESPACE, contentHash: 'h-key' }));
    for (const time of [now, { validAt: at('2026-04-01'), knownAt: at('2026-05-15') }]) {
      results.push(
        await store.searchFactsByKeyword({
          namespace: NAMESPACE,
          text: MARKER,
          time,
          limit: 10,
          access: null,
        }),
      );
      results.push(
        await store.searchFactsByVector({
          namespace: NAMESPACE,
          vector: new Float32Array([0, 0, 0, 1]),
          time,
          limit: 10,
          access: null,
        }),
      );
    }
    return results;
  };
  const containsMarker = (value: unknown): boolean =>
    JSON.stringify(value).toLowerCase().includes(MARKER.toLowerCase());

  test('U1: after a purge, no read method returns the purged text for any identifier involved', async () => {
    await buildSecret();
    expect(containsMarker(await readEverything())).toBe(true);

    const purged = await purgeKey();

    expect(purged.ok).toBe(true);
    expect(containsMarker(await readEverything())).toBe(false);
  });
  test('U2: after a purge, neither lane returns a purged fact for a question made of the text', async () => {
    await buildSecret();
    const before = { validAt: at('2026-05-05'), knownAt: at('2026-05-05') };

    await purgeKey();

    const byKeyword = await store.searchFactsByKeyword({
      namespace: NAMESPACE,
      text: MARKER,
      time: before,
      limit: 10,
      access: null,
    });
    const byVector = await store.searchFactsByVector({
      namespace: NAMESPACE,
      vector: new Float32Array([0, 0, 0, 1]),
      time: before,
      limit: 10,
      access: null,
    });
    expect(byKeyword.ok && byKeyword.value).toEqual([]);
    expect(byVector.ok && byVector.value.map(({ fact }) => fact.id)).not.toContain('k-1');
  });
  test('U3: a purge leaves the unrelated facts and sources unchanged, removes no row, and audits each purged row once', async () => {
    await buildSecret();
    const unrelated = async () =>
      JSON.stringify([
        await store.getFact({ namespace: NAMESPACE, factId: 'pg16', access: null }),
        await store.getFact({ namespace: NAMESPACE, factId: 'node22', access: null }),
        await store.getSource({ namespace: NAMESPACE, sourceId: 's-1' }),
      ]);
    const before = await unrelated();
    const factRows = (await listFactIds(store, 'all')).length;

    const purged = await purgeKey();

    expect(await unrelated()).toBe(before);
    expect((await listFactIds(store, 'all')).length).toBe(factRows);
    if (!purged.ok) throw new Error(purged.error.message);
    const purgeActions = [];
    for (const factId of purged.value.purgedFactIds) {
      purgeActions.push(
        ...(await auditEntries(store, 'fact', factId)).filter((entry) => entry.action === 'fact.purged'),
      );
    }
    for (const sourceId of purged.value.purgedSourceIds) {
      purgeActions.push(
        ...(await auditEntries(store, 'source', sourceId)).filter(
          (entry) => entry.action === 'source.purged',
        ),
      );
    }
    expect([...purged.value.purgedFactIds].sort()).toEqual(['k-1', 'k-1e']);
    expect([...purged.value.purgedSourceIds].sort()).toEqual(['s-fix', 's-key', 's-rotated']);
    expect(purgeActions).toHaveLength(5);
    expect(new Set(purgeActions.map((entry) => entry.operation))).toEqual(new Set(['purge']));
    for (const sourceId of SOURCE_IDS) {
      const found = await store.getSource({ namespace: NAMESPACE, sourceId });
      expect(found.ok && found.value !== null, sourceId).toBe(true);
    }
  });
  test('U4: purging an already purged source succeeds and writes no further audit entry', async () => {
    await buildSecret();
    await purgeKey();
    const before = await auditEntries(store, 'source', 's-key');

    const again = await purgeKey('2026-07-01');

    expect(again.ok).toBe(true);
    expect(await auditEntries(store, 'source', 's-key')).toEqual(before);
  });
  test('U5: purging a source of another namespace returns not_found', async () => {
    await buildSecret();

    const result = await purgeKey('2026-06-01', 'repo:other');

    expect(result.ok ? null : result.error.code).toBe('not_found');
  });

  // --- Purge of an entity (FL-154, ADR 0049) ---
  // The fixture's repository "example" has every fact of the timeline. e-team is another entity,
  // named in a fact, a source and a proposal, and has a fact of its own.
  const TEAM = 'Zebra Crossing';
  const buildTeam = async (): Promise<void> => {
    const about = (id: string, statement: string, fields: Partial<Fact>): Change =>
      recordFact(fact(id, `about_${id}`, 'x', { statement, createdAt: at('2026-06-01'), ...fields }), {
        sourceIds: ['s-team'],
        singleValued: false,
      });
    const recorded = await store.commit(
      changeSet('op-team', '2026-06-01', [
        { kind: 'create_entity', entity: { ...entity('e-team', TEAM, 'team'), createdAt: at('2026-06-01') } },
        teamSource('s-team', `The ${TEAM} team owns it.`),
        about('t-own', 'It meets on Monday.', { subjectEntityId: 'e-team' }),
        about('t-link', 'Example is owned by the team.', { object: { kind: 'entity', entityId: 'e-team' } }),
        about('t-named', `Example was built by ZEBRA  crossing.`, {}),
        about('t-value', 'Example has an owner.', { object: { kind: 'value', value: `ask ${TEAM}` } }),
        about('t-other', 'Example uses Zebra Crossings paint.', {}),
      ]),
    );
    if (!recorded.ok) throw new Error(recorded.error.message);
  };
  const teamSource = (id: string, content: string, locator: string | null = null): Change => ({
    kind: 'record_source',
    source: { ...source(id, '2026-06-01', content), locator },
  });
  const purgeTargets = (operationId: string, ...targets: readonly ['fact' | 'source' | 'entity', string][]) =>
    changeSet(
      operationId,
      '2026-06-05',
      targets.map(([targetKind, targetId]) => ({ kind: 'purge_content', targetKind, targetId })),
      { operation: 'purge', trigger: 'person', reasonCode: 'erasure_requested' },
    );
  const mentions = async (...names: readonly string[]) => {
    const found = await store.findNameMentions({ namespace: NAMESPACE, names });
    if (!found.ok) throw new Error(found.error.message);
    return {
      entities: found.value.entities.map(({ id }) => id),
      facts: found.value.facts.map(({ fact }) => fact.id),
      sources: found.value.sources.map(({ id }) => id),
      proposals: found.value.proposals.map(({ id }) => id),
    };
  };

  test('N1: every row that holds a name is found, whatever the case and spacing, and a longer word is not', async () => {
    await buildTeam();
    await store.commit(
      changeSet('op-n1', '2026-06-02', [
        teamSource('s-n1', 'Nothing here.', 'notes/zebra crossing.md'),
        {
          kind: 'record_proposal',
          proposal: {
            ...proposal('p-n1', '2026-06-02'),
            sourceId: 's-n1',
            newFact: {
              fact: {
                subjectEntityId: 'e-repo',
                predicate: 'owned_by',
                object: { kind: 'entity', entityId: 'planned' },
                statement: 'Another team owns it.',
                confidence: 1,
                validFrom: null,
                validTo: null,
              },
              newEntities: [{ id: 'planned', type: 'team', name: 'Zebra Crossing (North)' }],
            },
          },
        },
      ]),
    );

    expect(await mentions(TEAM)).toEqual({
      entities: ['e-team'],
      facts: ['t-named', 't-value'],
      sources: ['s-team', 's-n1'],
      proposals: ['p-n1'],
    });
    expect(await mentions('no such name', 'zebra crossing (north)')).toEqual({
      entities: [],
      facts: [],
      sources: [],
      proposals: ['p-n1'],
    });
    expect(await mentions()).toEqual({ entities: [], facts: [], sources: [], proposals: [] });
  });
  test('N2: purging the source of a proposal also removes the names of the entities it would create', async () => {
    await buildTeam();
    await store.commit(
      changeSet('op-n2', '2026-06-02', [
        teamSource('s-n2', 'Two teams.'),
        {
          kind: 'record_proposal',
          proposal: {
            ...proposal('p-n2', '2026-06-02'),
            sourceId: 's-n2',
            newFact: {
              fact: {
                subjectEntityId: 'planned-1',
                predicate: 'works_with',
                object: { kind: 'entity', entityId: 'planned-2' },
                statement: 'They work together.',
                confidence: 1,
                validFrom: null,
                validTo: null,
              },
              newEntities: [
                { id: 'planned-1', type: 'team', name: 'North' },
                { id: 'planned-2', type: 'team', name: 'South' },
              ],
            },
          },
        },
      ]),
    );

    const purged = await store.commit(purgeTargets('op-n2p', ['source', 's-n2']));

    expect(purged.ok).toBe(true);
    const listed = await store.listProposalsOfFact({ namespace: NAMESPACE, factId: 'pg16' });
    expect(listed.ok && listed.value.map(({ newFact }) => newFact?.newEntities)).toEqual([
      [
        { id: 'planned-1', type: 'team', name: '[purged]' },
        { id: 'planned-2', type: 'team', name: '[purged]' },
      ],
    ]);
  });
  test('N3: an entity with a fact that is not purged is refused, whichever side of the fact it is on', async () => {
    await buildTeam();

    const before = await store.commit(purgeTargets('op-n3a', ['entity', 'e-team']));
    const withSubject = await store.commit(purgeTargets('op-n3b', ['fact', 't-own'], ['entity', 'e-team']));

    expect(before.ok ? null : [before.error.code, before.error.relatedFactIds]).toEqual([
      'conflict',
      ['t-own', 't-link'],
    ]);
    expect(withSubject.ok ? null : withSubject.error.code).toBe('conflict');
    expect((await mentions(TEAM)).entities).toEqual(['e-team']);
  });
  test('N4: a purged entity is not found or listed, keeps its identifier in its facts, and is audited once', async () => {
    await buildTeam();

    const purged = await store.commit(
      purgeTargets('op-n4', ['fact', 't-own'], ['fact', 't-link'], ['entity', 'e-team']),
    );

    expect(purged.ok).toBe(true);
    expect((await mentions(TEAM, '[purged]')).entities).toEqual([]);
    for (const name of [TEAM, '[purged]', '[purged] e-team']) {
      expect(await store.findEntities({ namespace: NAMESPACE, name, type: null })).toEqual({
        ok: true,
        value: [],
      });
      expect(await store.findEntities({ namespace: NAMESPACE, name, type: 'team' })).toEqual({
        ok: true,
        value: [],
      });
    }
    const listed = await store.listEntities({ namespace: NAMESPACE, afterEntityId: null, limit: 10 });
    expect(listed.ok && listed.value.map(({ id }) => id)).toEqual(['e-repo']);
    const read = await store.getFact({ namespace: NAMESPACE, factId: 't-own', access: null });
    expect(read.ok && [read.value?.subject.id, read.value?.subject.name]).toEqual(['e-team', '[purged]']);
    expect((await auditEntries(store, 'entity', 'e-team')).map((entry) => entry.action)).toEqual([
      'entity.created',
      'entity.purged',
    ]);
  });
  test('N5: no fact, merge or merge proposal can name a purged entity, and it cannot be purged again', async () => {
    await buildTeam();
    await store.commit(purgeTargets('op-n5', ['fact', 't-own'], ['fact', 't-link'], ['entity', 'e-team']));
    const link = { fromEntityId: 'e-team', intoEntityId: 'e-repo' };
    const attempts: readonly [string, Change][] = [
      [
        'fact',
        recordFact(fact('t-new', 'p', 'v', { subjectEntityId: 'e-team', createdAt: at('2026-06-06') })),
      ],
      [
        'merge',
        {
          kind: 'merge_entities',
          merge: { id: 'm-n5', namespace: NAMESPACE, ...link, mergedAt: at('2026-06-06'), undoneAt: null },
          singleValuedPredicates: [],
        },
      ],
      [
        'proposal',
        {
          kind: 'record_merge_proposal',
          proposal: {
            id: 'mp-n5',
            namespace: NAMESPACE,
            ...link,
            reasonCode: 'same_entity',
            proposedAt: at('2026-06-06'),
            state: 'pending',
            decidedAt: null,
          },
        },
      ],
    ];
    const codes = [];
    for (const [name, change] of attempts) {
      const result = await store.commit(changeSet(`op-n5-${name}`, '2026-06-06', [change]));
      codes.push(result.ok ? 'ok' : result.error.code);
    }
    const again = await store.commit(purgeTargets('op-n5-again', ['entity', 'e-team']));
    const missing = await store.commit(purgeTargets('op-n5-missing', ['entity', 'e-none']));

    expect(codes).toEqual(['not_found', 'not_found', 'not_found']);
    expect(again.ok ? null : again.error.code).toBe('invalid_input');
    expect(missing.ok ? null : missing.error.code).toBe('not_found');
  });
  test('N6: the name of a purged entity can be recorded again as another entity, and purged again', async () => {
    await buildTeam();
    await store.commit(purgeTargets('op-n6', ['fact', 't-own'], ['fact', 't-link'], ['entity', 'e-team']));

    const recorded = await store.commit(
      changeSet('op-n6b', '2026-06-06', [
        {
          kind: 'create_entity',
          entity: { ...entity('e-team-2', TEAM, 'team'), createdAt: at('2026-06-06') },
        },
      ]),
    );
    const purged = await store.commit(purgeTargets('op-n6c', ['entity', 'e-team-2']));

    expect([recorded.ok, purged.ok]).toEqual([true, true]);
  });
  test('N7: purgeEntity leaves no text that names the entity, and only what is about something else', async () => {
    await buildTeam();
    let count = 0;
    const newId = (): string => {
      count += 1;
      return `n7-${count}`;
    };
    const result = await purgeEntity(
      { store, caller: null, now: () => at('2026-06-05'), newId },
      { namespace: NAMESPACE, trigger: 'person', reasonCode: 'erasure_requested', entityId: 'e-team' },
    );

    expect(result.ok && [...result.value.purgedFactIds].sort()).toEqual([
      't-link',
      't-named',
      't-own',
      't-value',
    ]);
    expect(await mentions(TEAM)).toEqual({ entities: [], facts: [], sources: [], proposals: [] });
    const kept = await store.getFact({ namespace: NAMESPACE, factId: 't-other', access: null });
    expect(kept.ok && [kept.value?.fact.purgedAt, kept.value?.sources[0]?.content]).toEqual([
      null,
      '[purged]',
    ]);
  });

  // --- Usage (FL-055) ---
  test('W1: recording usage sets the time and raises the count of each fact by one, and writes no audit entry', async () => {
    const ids = ['pg16', 'node22', 'pg14-ended'];
    const auditBefore = await Promise.all(ids.map((id) => auditEntries(store, 'fact', id)));
    expect(await store.getUsageTrackingStart({ namespace: NAMESPACE })).toEqual({ ok: true, value: null });

    const first = await store.recordFactUsage({
      namespace: NAMESPACE,
      factIds: ids,
      recalledAt: at('2026-06-01'),
    });
    const second = await store.recordFactUsage({
      namespace: NAMESPACE,
      factIds: ids,
      recalledAt: at('2026-06-02'),
    });

    expect([first, second]).toEqual([
      { ok: true, value: null },
      { ok: true, value: null },
    ]);
    for (const factId of ids) {
      expect(await store.getFactUsage({ namespace: NAMESPACE, factId })).toEqual({
        ok: true,
        value: { factId, lastRecalledAt: at('2026-06-02'), recallCount: 2 },
      });
    }
    expect(await Promise.all(ids.map((id) => auditEntries(store, 'fact', id)))).toEqual(auditBefore);
    expect(await store.getUsageTrackingStart({ namespace: NAMESPACE })).toEqual({
      ok: true,
      value: at('2026-06-01'),
    });
  });
  test('W2: recording usage for an unknown fact changes nothing and returns no error', async () => {
    const before = await snapshot(store);

    const result = await store.recordFactUsage({
      namespace: NAMESPACE,
      factIds: ['missing'],
      recalledAt: at('2026-06-01'),
    });

    expect(result).toEqual({ ok: true, value: null });
    expect(await store.getFactUsage({ namespace: NAMESPACE, factId: 'missing' })).toEqual({
      ok: true,
      value: null,
    });
    expect(await store.getUsageTrackingStart({ namespace: NAMESPACE })).toEqual({ ok: true, value: null });
    expect(await snapshot(store)).toBe(before);
  });
  test('W3: a fact never recalled has no usage', async () => {
    expect(await store.getFactUsage({ namespace: NAMESPACE, factId: 'pg16' })).toEqual({
      ok: true,
      value: null,
    });
  });

  // --- The caller of a change set (FL-120, ADR 0038) ---
  const attachingFor = (operationId: string, callerId: string | null) =>
    changeSet(
      operationId,
      '2026-06-02',
      [
        { kind: 'attach_source', factId: 'pg16', sourceId: 's-1' },
        { kind: 'adjust_confidence', factId: 'pg16', confidence: 0.5 },
      ],
      { reasonCode: 'restated', callerId },
    );
  const adjustingFor = (operationId: string, callerId: string | null) =>
    changeSet(operationId, '2026-06-03', [{ kind: 'adjust_confidence', factId: 'pg16', confidence: 0.4 }], {
      operation: 'confidence_adjustment',
      reasonCode: 'unused',
      callerId,
    });

  test('O1: every audit entry of a change set made for a caller names it, and one made with no caller names none', async () => {
    await createCallerOne();

    const forCaller = await store.commit(attachingFor('op-o1', 'c-1'));
    const forNone = await store.commit(adjustingFor('op-o2', null));
    const entries = await auditEntries(store, 'fact', 'pg16');

    expect([forCaller.ok, forNone.ok]).toEqual([true, true]);
    expect(entries.slice(-3).map(({ operationId, callerId }) => [operationId, callerId])).toEqual([
      ['op-o1', 'c-1'],
      ['op-o1', 'c-1'],
      ['op-o2', null],
    ]);
    expect(entries[0]?.callerId).toBeNull();
  });

  test('O2: a change set whose caller is unknown or of another namespace writes nothing and is refused', async () => {
    const created = await store.createCaller({
      caller: caller('c-other', { namespace: 'repo:other' }),
      token: token('t-other', 'c-other', DIGEST_B, { namespace: 'repo:other' }),
    });
    const pg16 = () => store.getFact({ namespace: NAMESPACE, factId: 'pg16', access: null });
    const before = [await auditEntries(store, 'fact', 'pg16'), await pg16()];

    const unknown = await commitCode(store, attachingFor('op-o3', 'c-unknown'));
    const foreign = await commitCode(store, attachingFor('op-o4', 'c-other'));

    expect(created.ok).toBe(true);
    expect([unknown, foreign]).toEqual(['not_found', 'not_found']);
    expect([await auditEntries(store, 'fact', 'pg16'), await pg16()]).toEqual(before);
  });

  /** A store holding only the first commit of the timeline, to read the receipt of the second. */
  async function createStoreWithFirstCommit(): Promise<MemoryStore> {
    const fresh = await createStore();
    const first = await fresh.commit(firstCommit(EXAMPLE_PLACE));
    if (!first.ok) throw new Error(first.error.message);
    return fresh;
  }

  return registered;
}

const OTHER_PLACE: FixturePlace = { namespace: 'repo:other', prefix: 'other-' };

/** Registers cases that all start from the fixture, and counts them. */
function startCases(createStore: () => Promise<MemoryStore>, alsoWriteOtherNamespace: boolean) {
  const state: { store: MemoryStore | null; registered: number } = { store: null, registered: 0 };
  beforeEach(async () => {
    state.store = await createStore();
    await writeTimeline(state.store);
    if (alsoWriteOtherNamespace) await writeTimeline(state.store, OTHER_PLACE);
  });
  afterEach(async () => {
    await state.store?.close();
  });
  return {
    /** The store of the running case. */
    store(): MemoryStore {
      if (state.store === null) throw new Error('No store: a case ran outside its setup.');
      return state.store;
    },
    test(name: string, run: () => Promise<void>): void {
      state.registered += 1;
      it(name, run);
    },
    count: (): number => state.registered,
  };
}

/** A fact for the database predicate of the example repository, with the given valid period. */
function databaseFact(id: string, value: string, validFrom: string | null, validTo: string | null): Fact {
  return fact(id, DATABASE, value, {
    validFrom: validFrom === null ? null : at(validFrom),
    validTo: validTo === null ? null : at(validTo),
    createdAt: at('2026-06-01'),
  });
}

function registerSingleValueRuleAndNamespaces(
  createStore: () => Promise<MemoryStore>,
  openTwoStoresOnOneFile: ContractOptions['openTwoStoresOnOneFile'],
): number {
  const cases = startCases(createStore, true);
  const commit = (changes: readonly Change[], fields: Partial<ChangeSet> = {}) =>
    cases.store().commit(changeSet('op-rule', '2026-06-01', changes, fields));

  // --- The single-value rule refuses ---
  const conflicts = (
    name: string,
    changes: () => readonly Change[],
    overlapping: readonly string[],
  ): void => {
    cases.test(name, async () => {
      const before = await listFactIds(cases.store(), 'all');
      const result = await commit(changes());
      expect(result.ok ? null : result.error.code).toBe('conflict');
      if (!result.ok) expect([...result.error.relatedFactIds].sort()).toEqual([...overlapping].sort());
      expect(await listFactIds(cases.store(), 'all')).toEqual(before);
    });
  };
  conflicts(
    'S1: a second open-ended value overlaps the current one',
    () => [recordFact(databaseFact('pg17', 'PostgreSQL 17', '2026-06-01', null))],
    ['pg16'],
  );
  conflicts(
    'S2: an older fact arriving late overlaps the ended fact it would contradict',
    () => [recordFact(databaseFact('pg13', 'PostgreSQL 13', '2024-01-01', '2025-09-01'))],
    ['pg14-ended'],
  );
  conflicts(
    'S3: a fact dated in the future overlaps the open-ended current one',
    () => [recordFact(databaseFact('pg18', 'PostgreSQL 18', '2027-01-01', null))],
    ['pg16'],
  );
  conflicts(
    'S4: an unknown start overlaps everything before its end',
    () => [recordFact(databaseFact('pg12', 'PostgreSQL 12', null, '2025-07-01'))],
    ['pg14-ended'],
  );
  conflicts(
    'S5: the same value again overlaps too, because the store does not compare objects',
    () => [recordFact(databaseFact('pg16-again', 'PostgreSQL 16', '2026-03-15', null))],
    ['pg16'],
  );
  cases.test('S6: two overlapping facts recorded in one change set are refused', async () => {
    const before = await listFactIds(cases.store(), 'all');
    const result = await commit([
      recordFact(fact('port-a', 'listens_on_port', '5432', { createdAt: at('2026-06-01') })),
      recordFact(fact('port-b', 'listens_on_port', '5433', { createdAt: at('2026-06-01') })),
    ]);
    expect(result.ok ? null : result.error.code).toBe('conflict');
    expect(await listFactIds(cases.store(), 'all')).toEqual(before);
  });

  // --- The single-value rule allows ---
  cases.test('A1: a period that ends where another starts is accepted', async () => {
    expect(
      (await commit([recordFact(databaseFact('pg13', 'PostgreSQL 13', '2024-01-01', '2025-06-01'))])).ok,
    ).toBe(true);
    expect((await listFactIds(cases.store(), 'live', { predicate: DATABASE })).sort()).toEqual([
      'pg13',
      'pg14-ended',
      'pg16',
    ]);
  });
  cases.test('A2: two open-ended facts for a multi-valued predicate are both accepted', async () => {
    const depends = (id: string, value: string) =>
      recordFact(fact(id, 'depends_on', value, { createdAt: at('2026-06-01') }), { singleValued: false });
    expect((await commit([depends('dep-zod', 'zod'), depends('dep-vitest', 'vitest')])).ok).toBe(true);
    expect((await listFactIds(cases.store(), 'live', { predicate: 'depends_on' })).sort()).toEqual([
      'dep-vitest',
      'dep-zod',
    ]);
  });
  cases.test('A3: a change set that invalidates a fact and records its replacement is accepted', async () => {
    const result = await commit(
      [
        recordFact(databaseFact('pg16-corrected', 'PostgreSQL 16.1', '2026-03-15', null)),
        { kind: 'invalidate_fact', factId: 'pg16', supersededByFactId: 'pg16-corrected' },
      ],
      { operation: 'correction', reasonCode: 'reported_wrong' },
    );
    expect(result.ok).toBe(true);
    expect(await listFactIds(cases.store(), { validAt: NOW, knownAt: NOW }, { predicate: DATABASE })).toEqual(
      ['pg16-corrected'],
    );
  });
  cases.test(
    'A5: a fact that its own change set records and invalidates is not held to the rule',
    async () => {
      const result = await commit(
        [
          recordFact(databaseFact('pg17', 'PostgreSQL 17', '2026-06-01', null)),
          { kind: 'invalidate_fact', factId: 'pg17', supersededByFactId: null },
        ],
        { operation: 'retraction', reasonCode: 'reported_wrong' },
      );
      expect(result.ok).toBe(true);
      expect((await listFactIds(cases.store(), 'live', { predicate: DATABASE })).sort()).toEqual([
        'pg14-ended',
        'pg16',
      ]);
    },
  );
  cases.test('A4: an open-ended fact for the same subject and another predicate is accepted', async () => {
    expect(
      (await commit([recordFact(fact('port', 'listens_on_port', '5432', { createdAt: at('2026-06-01') }))]))
        .ok,
    ).toBe(true);
  });

  // The change set of reviseValidTime (FL-044): the upgrade moved from 15 March to 1 March.
  const movedBoundary = {
    endedCopy: recordFact(databaseFact('pg14-revised', 'PostgreSQL 14', '2025-06-01', '2026-03-01'), {
      embedding: { copyFromFactId: 'pg14-ended' },
    }),
    endedInvalidated: { kind: 'invalidate_fact', factId: 'pg14-ended', supersededByFactId: 'pg14-revised' },
    successorCopy: recordFact(databaseFact('pg16-revised', 'PostgreSQL 16', '2026-03-01', null), {
      embedding: { copyFromFactId: 'pg16' },
    }),
    successorInvalidated: { kind: 'invalidate_fact', factId: 'pg16', supersededByFactId: 'pg16-revised' },
  } as const;
  cases.test(
    'A6: a change set that moves the boundary between two neighbouring facts is accepted, and half of it is refused',
    async () => {
      const revision = { operation: 'revision', reasonCode: 'period_corrected' } as const;
      const before = await listFactIds(cases.store(), 'all');
      const half = await commit([movedBoundary.successorCopy, movedBoundary.successorInvalidated], revision);
      expect(half.ok ? null : half.error.code).toBe('conflict');
      if (!half.ok) expect(half.error.relatedFactIds).toEqual(['pg14-ended']);
      expect(await listFactIds(cases.store(), 'all')).toEqual(before);

      const whole = await commit(
        [
          movedBoundary.endedCopy,
          movedBoundary.endedInvalidated,
          movedBoundary.successorCopy,
          movedBoundary.successorInvalidated,
        ],
        revision,
      );
      expect(whole.ok).toBe(true);
      expect((await listFactIds(cases.store(), 'live', { predicate: DATABASE })).sort()).toEqual([
        'pg14-revised',
        'pg16-revised',
      ]);
      expect(
        await listFactIds(
          cases.store(),
          { validAt: at('2026-03-10'), knownAt: NOW },
          { predicate: DATABASE },
        ),
      ).toEqual(['pg16-revised']);
    },
  );

  // --- Entity merges (FL-052) ---
  // e-twin, a second repository entity, depends on redis; it is merged into e-repo.
  const twinCommit = (twinType = 'repository') =>
    commit([
      { kind: 'create_entity', entity: entity('e-twin', 'example-two', twinType) },
      recordFact(
        fact('twin-redis', 'depends_on', 'redis', { subjectEntityId: 'e-twin', createdAt: at('2026-06-01') }),
        {
          singleValued: false,
          embedding: new Float32Array([0, 0, 0, 1]),
        },
      ),
    ]);
  const mergeChange = (id: string, fromEntityId: string, intoEntityId: string): Change => ({
    kind: 'merge_entities',
    merge: {
      id,
      namespace: NAMESPACE,
      fromEntityId,
      intoEntityId,
      mergedAt: at('2026-06-02'),
      undoneAt: null,
    },
    singleValuedPredicates: [DATABASE, NODE],
  });
  const merged = { operation: 'merge', reasonCode: 'same_entity' } as const;
  const mergeTwin = async (): Promise<void> => {
    const result = await cases
      .store()
      .commit(changeSet('op-merge', '2026-06-02', [mergeChange('m-1', 'e-twin', 'e-repo')], merged));
    if (!result.ok) throw new Error(result.error.message);
  };
  const liveOf = async (subjectEntityId: string) => {
    const listed = await cases.store().listFacts({
      namespace: NAMESPACE,
      subjectEntityId,
      predicate: null,
      touchingEntityIds: null,
      supersededByFactId: null,
      time: 'live',
      limit: 100,
      access: null,
    });
    if (!listed.ok) throw new Error(listed.error.message);
    return listed.value;
  };

  cases.test(
    'M1: after a merge, a read by either identifier returns the facts of both under the entity merged into',
    async () => {
      await twinCommit();
      await mergeTwin();

      for (const asked of ['e-repo', 'e-twin']) {
        const found = await liveOf(asked);
        expect(found.map(({ fact }) => fact.id).sort(), asked).toEqual([
          'node22',
          'pg14-ended',
          'pg16',
          'twin-redis',
        ]);
        expect(new Set(found.map(({ subject }) => subject.id)), asked).toEqual(new Set(['e-repo']));
      }
      const now = { validAt: NOW, knownAt: NOW };
      const byKeyword = await cases
        .store()
        .searchFactsByKeyword({ namespace: NAMESPACE, text: 'redis', time: now, limit: 5, access: null });
      const byVector = await cases.store().searchFactsByVector({
        namespace: NAMESPACE,
        vector: new Float32Array([0, 0, 0, 1]),
        time: now,
        limit: 1,
        access: null,
      });
      expect(byKeyword.ok && byKeyword.value.map(({ fact, subject }) => [fact.id, subject.id])).toEqual([
        ['twin-redis', 'e-repo'],
      ]);
      expect(byVector.ok && byVector.value.map(({ fact, subject }) => [fact.id, subject.id])).toEqual([
        ['twin-redis', 'e-repo'],
      ]);
      const touching = await cases.store().listFacts({
        namespace: NAMESPACE,
        subjectEntityId: null,
        predicate: 'depends_on',
        touchingEntityIds: ['e-repo'],
        supersededByFactId: null,
        time: 'live',
        limit: 100,
        access: null,
      });
      expect(touching.ok && touching.value.map(({ fact }) => fact.id)).toEqual(['twin-redis']);
    },
  );
  cases.test('M2: a merge changes no entity row and no fact row', async () => {
    await twinCommit();
    const rows = async () => {
      const facts = await cases.store().listFacts({
        namespace: NAMESPACE,
        subjectEntityId: null,
        predicate: null,
        touchingEntityIds: null,
        supersededByFactId: null,
        time: 'all',
        limit: 1000,
        access: null,
      });
      return JSON.stringify([
        await cases.store().findEntities({ namespace: NAMESPACE, name: 'example', type: null }),
        await cases.store().findEntities({ namespace: NAMESPACE, name: 'example-two', type: null }),
        facts.ok ? facts.value.map(({ fact }) => fact) : null,
      ]);
    };
    const before = await rows();

    await mergeTwin();

    expect(await rows()).toBe(before);
  });
  cases.test('M3: entities of different types can be merged, and are read together', async () => {
    await twinCommit('dependency');
    await mergeTwin();

    expect((await liveOf('e-twin')).map(({ fact }) => fact.id).sort()).toEqual([
      'node22',
      'pg14-ended',
      'pg16',
      'twin-redis',
    ]);
  });
  cases.test('M4: after a merge, the single-value rule holds across both entities', async () => {
    await twinCommit();
    await mergeTwin();
    const before = await listFactIds(cases.store(), 'all');

    const result = await commit([
      recordFact(
        fact('twin-pg17', DATABASE, 'PostgreSQL 17', {
          subjectEntityId: 'e-twin',
          validFrom: at('2026-06-01'),
          createdAt: at('2026-06-03'),
        }),
      ),
    ]);

    expect(result.ok ? null : result.error.code).toBe('conflict');
    if (!result.ok) expect(result.error.relatedFactIds).toEqual(['pg16']);
    expect(await listFactIds(cases.store(), 'all')).toEqual(before);
  });
  cases.test(
    'M5: a merge is refused for one entity, an entity already merged, a cycle, or another namespace',
    async () => {
      await twinCommit();
      const code = async (change: Change) => {
        const result = await cases.store().commit(changeSet('op-merge-x', '2026-06-02', [change], merged));
        return result.ok ? null : result.error.code;
      };

      expect(await code(mergeChange('m-self', 'e-repo', 'e-repo'))).toBe('invalid_input');
      await mergeTwin();
      expect(await code(mergeChange('m-again', 'e-twin', 'e-repo'))).toBe('already_exists');
      expect(await code(mergeChange('m-cycle', 'e-repo', 'e-twin'))).toBe('invalid_input');
      expect(await code(mergeChange('m-other', 'other-e-repo', 'e-repo'))).toBe('not_found');
    },
  );
  cases.test('M6: a merge writes one audit entry about the entity merged from', async () => {
    await twinCommit();
    await mergeTwin();

    const entries = await cases
      .store()
      .listAuditEntries({ namespace: NAMESPACE, targetKind: 'entity', targetId: 'e-twin' });
    expect(entries.ok && entries.value.filter(({ action }) => action === 'entity.merged')).toMatchObject([
      { operation: 'merge', reasonCode: 'same_entity', detail: { intoEntityId: 'e-repo', mergeId: 'm-1' } },
    ]);
  });
  cases.test(
    'M7: listEntityMerges returns the merges of one namespace with their two entities and times',
    async () => {
      await twinCommit();
      await mergeTwin();

      expect(await cases.store().listEntityMerges({ namespace: NAMESPACE })).toEqual({
        ok: true,
        value: [
          {
            id: 'm-1',
            namespace: NAMESPACE,
            fromEntityId: 'e-twin',
            intoEntityId: 'e-repo',
            mergedAt: at('2026-06-02'),
            undoneAt: null,
          },
        ],
      });
      expect(await cases.store().listEntityMerges({ namespace: OTHER_PLACE.namespace })).toEqual({
        ok: true,
        value: [],
      });
    },
  );

  // --- Undo, chains and refused merges (FL-063) ---
  const undoChange = (mergeId: string, fromEntityId: string): Change => ({
    kind: 'undo_entity_merge',
    mergeId,
    fromEntityId,
  });
  const thirdCommit = () =>
    commit([
      { kind: 'create_entity', entity: entity('e-third', 'example-three', 'repository') },
      recordFact(
        fact('third-zod', 'depends_on', 'zod', { subjectEntityId: 'e-third', createdAt: at('2026-06-01') }),
        {
          singleValued: false,
          embedding: new Float32Array([0, 1, 1, 0]),
        },
      ),
    ]);
  const idsOf = async (subjectEntityId: string) =>
    (await liveOf(subjectEntityId)).map(({ fact }) => fact.id).sort();
  const subjectsOf = async (subjectEntityId: string) =>
    new Set((await liveOf(subjectEntityId)).map(({ subject }) => subject.id));
  const mergeWith = (id: string, from: string, into: string) =>
    cases.store().commit(changeSet('op-m', '2026-06-02', [mergeChange(id, from, into)], merged));
  const undo = (mergeId: string, from: string) =>
    cases.store().commit(changeSet('op-undo', '2026-06-04', [undoChange(mergeId, from)], merged));

  cases.test(
    'M8: after an undo, each identifier reads exactly its own facts, one recorded during the merge included',
    async () => {
      await twinCommit();
      await mergeTwin();
      const during = await commit([
        recordFact(
          fact('twin-zod', 'depends_on', 'zod', { subjectEntityId: 'e-twin', createdAt: at('2026-06-03') }),
          { singleValued: false },
        ),
      ]);
      expect(during.ok).toBe(true);

      expect((await undo('m-1', 'e-twin')).ok).toBe(true);

      expect(await idsOf('e-twin')).toEqual(['twin-redis', 'twin-zod']);
      expect(await subjectsOf('e-twin')).toEqual(new Set(['e-twin']));
      expect(await idsOf('e-repo')).toEqual(['node22', 'pg14-ended', 'pg16']);
    },
  );
  cases.test(
    'M9: the entity and fact rows are the same before a merge, after it, and after its undo',
    async () => {
      await twinCommit();
      const rows = async () => {
        const facts = await cases.store().listFacts({
          namespace: NAMESPACE,
          subjectEntityId: null,
          predicate: null,
          touchingEntityIds: null,
          supersededByFactId: null,
          time: 'all',
          limit: 1000,
          access: null,
        });
        return JSON.stringify([
          await cases.store().findEntities({ namespace: NAMESPACE, name: 'example-two', type: null }),
          facts.ok ? facts.value.map(({ fact }) => fact) : null,
        ]);
      };
      const before = await rows();
      await mergeTwin();
      const afterMerge = await rows();
      await undo('m-1', 'e-twin');

      expect([afterMerge, await rows()]).toEqual([before, before]);
    },
  );
  cases.test(
    'M10: in a chain, A into B and B into C, a read by A returns the facts of all three under C, in both lanes too',
    async () => {
      await twinCommit();
      await thirdCommit();
      expect((await mergeWith('m-ab', 'e-third', 'e-twin')).ok).toBe(true);
      expect((await mergeWith('m-bc', 'e-twin', 'e-repo')).ok).toBe(true);

      expect(await idsOf('e-third')).toEqual(['node22', 'pg14-ended', 'pg16', 'third-zod', 'twin-redis']);
      expect(await subjectsOf('e-third')).toEqual(new Set(['e-repo']));
      const now = { validAt: NOW, knownAt: NOW };
      const byKeyword = await cases
        .store()
        .searchFactsByKeyword({ namespace: NAMESPACE, text: 'zod', time: now, limit: 5, access: null });
      const byVector = await cases.store().searchFactsByVector({
        namespace: NAMESPACE,
        vector: new Float32Array([0, 1, 1, 0]),
        time: now,
        limit: 1,
        access: null,
      });
      expect(byKeyword.ok && byKeyword.value.map(({ fact, subject }) => [fact.id, subject.id])).toEqual([
        ['third-zod', 'e-repo'],
      ]);
      expect(byVector.ok && byVector.value.map(({ fact, subject }) => [fact.id, subject.id])).toEqual([
        ['third-zod', 'e-repo'],
      ]);
    },
  );
  cases.test(
    'M11: undoing the merge of B into C separates the chain there and leaves A merged into B',
    async () => {
      await twinCommit();
      await thirdCommit();
      await mergeWith('m-ab', 'e-third', 'e-twin');
      await mergeWith('m-bc', 'e-twin', 'e-repo');

      await undo('m-bc', 'e-twin');

      expect(await idsOf('e-third')).toEqual(['third-zod', 'twin-redis']);
      expect(await subjectsOf('e-third')).toEqual(new Set(['e-twin']));
      expect(await idsOf('e-repo')).toEqual(['node22', 'pg14-ended', 'pg16']);
      expect(await subjectsOf('e-repo')).toEqual(new Set(['e-repo']));
    },
  );
  cases.test(
    'M12: a merge of entities with different current values for a single-valued predicate is refused, naming both facts',
    async () => {
      await twinCommit();
      await commit([
        recordFact(
          fact('twin-pg17', DATABASE, 'PostgreSQL 17', {
            subjectEntityId: 'e-twin',
            validFrom: at('2026-05-01'),
            createdAt: at('2026-06-01'),
          }),
        ),
      ]);

      const result = await mergeWith('m-1', 'e-twin', 'e-repo');

      expect(result.ok ? null : result.error.code).toBe('conflict');
      if (!result.ok) expect([...result.error.relatedFactIds].sort()).toEqual(['pg16', 'twin-pg17']);
      expect(await cases.store().listEntityMerges({ namespace: NAMESPACE })).toEqual({ ok: true, value: [] });
    },
  );
  cases.test(
    'M13: entities of different types are merged when their values agree, both facts kept, and refused when they differ',
    async () => {
      await twinCommit('dependency');
      await commit([
        recordFact(
          fact('twin-pg16', DATABASE, 'PostgreSQL 16', {
            subjectEntityId: 'e-twin',
            validFrom: at('2026-03-15'),
            createdAt: at('2026-06-01'),
          }),
        ),
      ]);

      expect((await mergeWith('m-1', 'e-twin', 'e-repo')).ok).toBe(true);
      expect((await idsOf('e-repo')).filter((id) => id.includes('pg16'))).toEqual(['pg16', 'twin-pg16']);

      await commit([
        { kind: 'create_entity', entity: entity('e-fourth', 'example-four', 'dependency') },
        recordFact(
          fact('fourth-pg13', DATABASE, 'PostgreSQL 13', {
            subjectEntityId: 'e-fourth',
            createdAt: at('2026-06-01'),
          }),
        ),
      ]);
      const refused = await mergeWith('m-2', 'e-fourth', 'e-repo');
      expect(refused.ok ? null : refused.error.code).toBe('conflict');
    },
  );
  cases.test(
    'M14: a second undo is already_exists, and an unknown merge or one of another namespace is not_found',
    async () => {
      await twinCommit();
      await mergeTwin();
      const code = async (change: Change, namespace = NAMESPACE) => {
        const result = await cases
          .store()
          .commit(changeSet('op-undo', '2026-06-04', [change], { ...merged, namespace }));
        return result.ok ? null : result.error.code;
      };

      expect(await code(undoChange('m-1', 'e-twin'))).toBeNull();
      expect(await code(undoChange('m-1', 'e-twin'))).toBe('already_exists');
      expect(await code(undoChange('m-missing', 'e-twin'))).toBe('not_found');
      expect(await code(undoChange('m-1', 'e-twin'), OTHER_PLACE.namespace)).toBe('not_found');
    },
  );
  cases.test(
    'M15: an undo writes one audit entry about the entity merged from, and sets undoneAt',
    async () => {
      await twinCommit();
      await mergeTwin();

      await undo('m-1', 'e-twin');

      const entries = await cases
        .store()
        .listAuditEntries({ namespace: NAMESPACE, targetKind: 'entity', targetId: 'e-twin' });
      expect(
        entries.ok && entries.value.filter(({ action }) => action === 'entity.merge_undone'),
      ).toMatchObject([{ operation: 'merge', detail: { mergeId: 'm-1' } }]);
      const merges = await cases.store().listEntityMerges({ namespace: NAMESPACE });
      expect(merges.ok && merges.value[0]?.undoneAt).toBe(at('2026-06-04'));
    },
  );

  // --- Namespaces ---
  const OTHER = OTHER_PLACE.namespace;
  cases.test('N1: no read in one namespace returns a row of the other', async () => {
    const store = cases.store();
    expect((await listFactIds(store, 'all')).every((id) => !id.startsWith('other-'))).toBe(true);
    expect(
      (await listFactIds(store, 'all', { namespace: OTHER })).every((id) => id.startsWith('other-')),
    ).toBe(true);
    expect(await listFactIds(store, 'all', { namespace: OTHER })).toHaveLength(5);
    expect(await store.getFact({ namespace: NAMESPACE, factId: 'other-pg16', access: null })).toEqual({
      ok: true,
      value: null,
    });
    expect(await store.getFact({ namespace: OTHER, factId: 'pg16', access: null })).toEqual({
      ok: true,
      value: null,
    });
    const found = await store.findEntities({ namespace: NAMESPACE, name: 'example', type: null });
    expect(found.ok && found.value.map((e) => e.id)).toEqual(['e-repo']);
    expect(await store.getSource({ namespace: NAMESPACE, sourceId: 'other-s-1' })).toEqual({
      ok: true,
      value: null,
    });
    expect(
      await store.listAuditEntries({ namespace: NAMESPACE, targetKind: 'fact', targetId: 'other-pg14' }),
    ).toEqual({ ok: true, value: [] });
    const otherAudit = await store.listAuditEntries({
      namespace: OTHER,
      targetKind: 'fact',
      targetId: 'other-pg14',
    });
    expect(otherAudit.ok && otherAudit.value).toHaveLength(2);
  });
  cases.test(
    'N2b: a proposal for a fact of the other namespace returns not_found, and no read returns it',
    async () => {
      const store = cases.store();
      const result = await store.commit({
        namespace: NAMESPACE,
        operationId: 'op-n2b',
        operation: 'proposal',
        trigger: 'agent',
        callerId: null,
        reasonCode: 'judged_wrong',
        explainedBySourceId: 's-n2b',
        occurredAt: at('2026-06-01'),
        changes: [
          { kind: 'record_source', source: source('s-n2b', '2026-06-01', 'We run PostgreSQL 17.') },
          {
            kind: 'record_proposal',
            proposal: {
              id: 'p-n2b',
              namespace: NAMESPACE,
              storedFactId: 'other-pg16',
              supersession: { kind: 'correction' },
              newFact: {
                fact: {
                  subjectEntityId: 'e-repo',
                  predicate: DATABASE,
                  object: { kind: 'value', value: 'PostgreSQL 17' },
                  statement: 'The example repository runs PostgreSQL 17',
                  confidence: 0.9,
                  validFrom: null,
                  validTo: null,
                },
                newEntities: [],
              },
              sourceId: 's-n2b',
              reasonCode: 'judged_wrong',
              proposedAt: at('2026-06-01'),
              state: 'pending',
              decidedAt: null,
            },
          },
        ],
      });

      expect(result.ok ? null : result.error.code).toBe('not_found');
      expect(await store.listPendingProposals({ namespace: NAMESPACE, access: null })).toEqual({
        ok: true,
        value: [],
      });
      expect(await store.listPendingProposals({ namespace: OTHER, access: null })).toEqual({
        ok: true,
        value: [],
      });
    },
  );
  cases.test('N2: invalidating a fact of the other namespace returns not_found', async () => {
    const result = await commit([
      { kind: 'invalidate_fact', factId: 'other-pg16', supersededByFactId: null },
    ]);
    expect(result.ok ? null : result.error.code).toBe('not_found');
    expect(await listFactIds(cases.store(), 'live', { namespace: OTHER, predicate: DATABASE })).toContain(
      'other-pg16',
    );
  });
  cases.test(
    'N3: a fact whose subject, object or source belongs to the other namespace returns not_found',
    async () => {
      const note = (fields: Partial<Fact>) =>
        fact('f-x', 'has_note', 'x', { createdAt: at('2026-06-01'), ...fields });
      const code = async (change: Change) => {
        const result = await commit([change]);
        return result.ok ? null : result.error.code;
      };
      expect(await code(recordFact(note({ subjectEntityId: 'other-e-repo' }), { singleValued: false }))).toBe(
        'not_found',
      );
      expect(
        await code(
          recordFact(note({ object: { kind: 'entity', entityId: 'other-e-repo' } }), { singleValued: false }),
        ),
      ).toBe('not_found');
      expect(await code(recordFact(note({}), { sourceIds: ['other-s-1'], singleValued: false }))).toBe(
        'not_found',
      );
      expect(
        await code(
          recordFact(note({}), { embedding: { copyFromFactId: 'other-pg16' }, singleValued: false }),
        ),
      ).toBe('not_found');
    },
  );
  cases.test('N6: adjusting the confidence of a fact of the other namespace returns not_found', async () => {
    const before = await listFactIds(cases.store(), 'all', { namespace: OTHER });
    const result = await commit([{ kind: 'adjust_confidence', factId: 'other-pg16', confidence: 0.4 }], {
      operation: 'confidence_adjustment',
    });
    expect(result.ok ? null : result.error.code).toBe('not_found');
    const found = await cases.store().getFact({ namespace: OTHER, factId: 'other-pg16', access: null });
    expect(found.ok && found.value?.fact.confidence).toBe(1);
    expect(await listFactIds(cases.store(), 'all', { namespace: OTHER })).toEqual(before);
  });
  cases.test('N7: feedback on a fact of the other namespace returns not_found', async () => {
    const result = await commit(
      [
        {
          kind: 'record_feedback',
          feedback: {
            id: 'fb-other',
            namespace: NAMESPACE,
            factId: 'other-pg16',
            signal: 'wrong',
            trigger: 'agent',
            sourceId: null,
            recordedAt: at('2026-06-01'),
          },
        },
      ],
      { operation: 'feedback', reasonCode: 'feedback_given' },
    );
    expect(result.ok ? null : result.error.code).toBe('not_found');
    const entries = await cases
      .store()
      .listAuditEntries({ namespace: NAMESPACE, targetKind: 'feedback', targetId: 'fb-other' });
    expect(entries.ok && entries.value).toEqual([]);
  });
  cases.test('N9: a verification of a fact of the other namespace returns not_found', async () => {
    const result = await commit(
      [
        {
          kind: 'record_verification',
          verification: {
            id: 'vr-other',
            namespace: NAMESPACE,
            factId: 'other-pg16',
            outcome: 'source_missing',
            method: 'deterministic',
            verifiedAt: at('2026-06-01'),
          },
        },
      ],
      { operation: 'verification', trigger: 'maintenance', reasonCode: 'verification_due' },
    );
    expect(result.ok ? null : result.error.code).toBe('not_found');
    const entries = await cases
      .store()
      .listAuditEntries({ namespace: OTHER, targetKind: 'fact', targetId: 'other-pg16' });
    expect(entries.ok && entries.value.map((entry) => entry.action)).not.toContain('fact.verified');
  });
  cases.test('N10: the stale and orphaned lists return no fact of the other namespace', async () => {
    const missing = await cases.store().commit(
      changeSet(
        'other-op-missing',
        '2026-06-01',
        [
          {
            kind: 'record_verification',
            verification: {
              id: 'vr-other-missing',
              namespace: OTHER,
              factId: 'other-pg16',
              outcome: 'source_missing',
              method: 'deterministic',
              verifiedAt: at('2026-06-01'),
            },
          },
        ],
        {
          namespace: OTHER,
          operation: 'verification',
          trigger: 'maintenance',
          reasonCode: 'verification_due',
        },
      ),
    );
    if (!missing.ok) throw new Error(missing.error.message);
    const ids = async (namespace: string) => {
      const staleFacts = await cases.store().listStaleFacts({
        namespace,
        currentAt: NOW,
        notVerifiedSince: NOW,
        confidenceBelow: null,
        limit: 10,
      });
      const orphanedFacts = await cases.store().listOrphanedFacts({ namespace, limit: 10 });
      if (!staleFacts.ok || !orphanedFacts.ok) throw new Error('A list failed.');
      return [staleFacts.value, orphanedFacts.value].map((list) => list.map((found) => found.fact.id));
    };

    // other-pg16 counts as verified on 2026-06-01, so it comes after other-node22, recorded 2026-05-01.
    expect(await ids(NAMESPACE)).toEqual([['pg16', 'node22'], []]);
    expect(await ids(OTHER)).toEqual([['other-node22', 'other-pg16'], ['other-pg16']]);
  });
  cases.test('N11: listEntities returns no entity of the other namespace', async () => {
    const mine = await cases.store().listEntities({ namespace: NAMESPACE, afterEntityId: null, limit: 100 });
    const theirs = await cases.store().listEntities({ namespace: OTHER, afterEntityId: null, limit: 100 });

    expect(mine.ok && mine.value.map((found) => found.id)).toEqual(['e-repo']);
    expect(theirs.ok && theirs.value.map((found) => found.id)).toEqual(['other-e-repo']);
  });
  cases.test('N12: archiving or unarchiving a fact of the other namespace returns not_found', async () => {
    const archived = await commit([{ kind: 'archive_fact', archiveId: 'ar-other', factId: 'other-pg16' }], {
      operation: 'archive',
      trigger: 'person',
      reasonCode: 'requested',
    });
    const unarchived = await commit([{ kind: 'unarchive_fact', factId: 'other-pg16' }], {
      operation: 'archive',
      trigger: 'person',
      reasonCode: 'requested',
    });

    expect([archived, unarchived].map((result) => (result.ok ? null : result.error.code))).toEqual([
      'not_found',
      'not_found',
    ]);
    const found = await cases.store().getFact({ namespace: OTHER, factId: 'other-pg16', access: null });
    expect(found.ok && found.value?.archivedAt).toBeNull();
  });
  cases.test(
    'N8: usage recorded for a fact of the other namespace changes nothing, and usage is not read across namespaces',
    async () => {
      const store = cases.store();
      const result = await store.recordFactUsage({
        namespace: NAMESPACE,
        factIds: ['other-pg16'],
        recalledAt: at('2026-06-01'),
      });
      expect(result).toEqual({ ok: true, value: null });
      expect(await store.getFactUsage({ namespace: OTHER, factId: 'other-pg16' })).toEqual({
        ok: true,
        value: null,
      });
      await store.recordFactUsage({
        namespace: OTHER,
        factIds: ['other-pg16'],
        recalledAt: at('2026-06-01'),
      });
      expect(await store.getFactUsage({ namespace: NAMESPACE, factId: 'other-pg16' })).toEqual({
        ok: true,
        value: null,
      });
      expect(await store.getUsageTrackingStart({ namespace: NAMESPACE })).toEqual({ ok: true, value: null });
    },
  );
  cases.test('N4: a supersession link to a fact of the other namespace returns not_found', async () => {
    const result = await commit([
      { kind: 'invalidate_fact', factId: 'pg16', supersededByFactId: 'other-pg16' },
    ]);
    expect(result.ok ? null : result.error.code).toBe('not_found');
    expect(await listFactIds(cases.store(), 'live', { predicate: DATABASE })).toContain('pg16');
  });
  cases.test(
    'N5: the same entity in two namespaces is accepted, and the single-value rule does not cross them',
    async () => {
      // The fixture already holds the entity "example" in both namespaces.
      const ended = await commit(
        [
          recordFact(
            fact('pg16-ended', DATABASE, 'PostgreSQL 16', {
              validFrom: at('2026-03-15'),
              validTo: at('2026-06-01'),
              createdAt: at('2026-06-01'),
            }),
            {
              sourceIds: ['s-2'],
              embedding: { copyFromFactId: 'pg16' },
            },
          ),
          { kind: 'invalidate_fact', factId: 'pg16', supersededByFactId: 'pg16-ended' },
          recordFact(databaseFact('pg17', 'PostgreSQL 17', '2026-06-01', null)),
        ],
        { operation: 'succession', reasonCode: 'reported_ended' },
      );
      // The other namespace still has an open-ended PostgreSQL 16; it does not stand in the way.
      expect(ended.ok).toBe(true);
      expect(
        await listFactIds(
          cases.store(),
          { validAt: NOW, knownAt: NOW },
          { namespace: OTHER, predicate: DATABASE },
        ),
      ).toEqual(['other-pg16']);
    },
  );

  // --- Two stores on one file ---
  if (openTwoStoresOnOneFile !== undefined) {
    cases.test(
      'P1: of two stores on one file that each commit a different current value, exactly one succeeds',
      async () => {
        const [first, second] = await openTwoStoresOnOneFile();
        try {
          const seeded = await first.commit(firstCommit({ namespace: 'repo:shared', prefix: 'shared-' }));
          expect(seeded.ok).toBe(true);
          const port = (id: string, value: string) =>
            changeSet(
              `op-${id}`,
              '2026-06-01',
              [
                recordFact(
                  fact(id, 'listens_on_port', value, {
                    namespace: 'repo:shared',
                    subjectEntityId: 'shared-e-repo',
                    createdAt: at('2026-06-01'),
                  }),
                  {
                    sourceIds: ['shared-s-1'],
                  },
                ),
              ],
              { namespace: 'repo:shared' },
            );
          const results = [
            await first.commit(port('port-a', '5432')),
            await second.commit(port('port-b', '5433')),
          ];
          expect(results.filter((result) => result.ok)).toHaveLength(1);
          expect(
            results.map((result) => (result.ok ? null : result.error.code)).filter((code) => code !== null),
          ).toEqual(['conflict']);
        } finally {
          await first.close();
          await second.close();
        }
      },
    );
    cases.test(
      'P2: a merge on one store after a conflicting fact on another, on one file, is refused inside its commit',
      async () => {
        const [first, second] = await openTwoStoresOnOneFile();
        try {
          const shared = { namespace: 'repo:shared' };
          expect((await first.commit(firstCommit({ namespace: 'repo:shared', prefix: 'shared-' }))).ok).toBe(
            true,
          );
          const twin = await first.commit(
            changeSet(
              'op-twin',
              '2026-06-01',
              [
                {
                  kind: 'create_entity',
                  entity: entity('shared-e-twin', 'twin', 'repository', 'repo:shared'),
                },
              ],
              shared,
            ),
          );
          expect(twin.ok).toBe(true);
          const mergeIt = changeSet(
            'op-merge',
            '2026-06-02',
            [
              {
                kind: 'merge_entities',
                merge: {
                  id: 'm-shared',
                  namespace: 'repo:shared',
                  fromEntityId: 'shared-e-twin',
                  intoEntityId: 'shared-e-repo',
                  mergedAt: at('2026-06-02'),
                  undoneAt: null,
                },
                singleValuedPredicates: [DATABASE],
              },
            ],
            { ...shared, operation: 'merge', reasonCode: 'same_entity' },
          );
          const conflictingFact = changeSet(
            'op-pg17',
            '2026-06-02',
            [
              recordFact(
                fact('shared-twin-pg17', DATABASE, 'PostgreSQL 17', {
                  namespace: 'repo:shared',
                  subjectEntityId: 'shared-e-twin',
                  createdAt: at('2026-06-02'),
                }),
                { sourceIds: ['shared-s-1'] },
              ),
            ],
            shared,
          );

          // The fact is committed first, by the other store, after a caller of mergeEntities could
          // have checked; only the check inside the merge's own commit can then refuse it.
          const results = [await second.commit(conflictingFact), await first.commit(mergeIt)];

          expect(results.filter((result) => result.ok)).toHaveLength(1);
          expect(results.flatMap((result) => (result.ok ? [] : [result.error.code]))).toEqual(['conflict']);
        } finally {
          await first.close();
          await second.close();
        }
      },
    );
  }
  return cases.count();
}

function registerKeywordLane(createStore: () => Promise<MemoryStore>): number {
  const cases = startCases(createStore, true);
  const search = async (text: string, time: TimeFilter, namespace = NAMESPACE): Promise<string[]> => {
    const found = await cases
      .store()
      .searchFactsByKeyword({ namespace, text, time, limit: 10, access: null });
    if (!found.ok) throw new Error(found.error.message);
    return found.value.map((result) => result.fact.id);
  };
  cases.test(
    'K1: as of now, known at now, the keyword lane returns only the current fact that matches',
    async () => {
      expect(await search('postgresql', { validAt: NOW, knownAt: NOW })).toEqual(['pg16']);
    },
  );
  cases.test('K2: as of 2026-02-01, known at now, the keyword lane returns the ended fact', async () => {
    expect(await search('postgresql', { validAt: at('2026-02-01'), knownAt: NOW })).toEqual(['pg14-ended']);
  });
  cases.test(
    'K3: as of 2026-02-01, known at 2026-02-01, the keyword lane returns what was believed then',
    async () => {
      expect(await search('postgresql', { validAt: at('2026-02-01'), knownAt: at('2026-02-01') })).toEqual([
        'pg14',
      ]);
    },
  );
  cases.test('K4: a text that matches nothing returns an empty list', async () => {
    expect(await search('kubernetes', { validAt: NOW, knownAt: NOW })).toEqual([]);
  });
  cases.test('K5: the keyword lane returns nothing from the other namespace', async () => {
    expect(await search('postgresql', { validAt: NOW, knownAt: NOW }, OTHER_PLACE.namespace)).toEqual([
      'other-pg16',
    ]);
    expect(
      (await search('postgresql', { validAt: NOW, knownAt: NOW })).every((id) => !id.startsWith('other-')),
    ).toBe(true);
  });
  return cases.count();
}

function registerVectorLane(createStore: () => Promise<MemoryStore>): number {
  const cases = startCases(createStore, true);
  const PG14_VECTOR = new Float32Array([1, 0, 0, 0]);
  const search = async (time: TimeFilter, limit: number, namespace = NAMESPACE): Promise<string[]> => {
    const found = await cases
      .store()
      .searchFactsByVector({ namespace, vector: PG14_VECTOR, time, limit, access: null });
    if (!found.ok) throw new Error(found.error.message);
    return found.value.map((result) => result.fact.id);
  };
  cases.test(
    'V1: as of now, known at now, with a limit of 1, the time filter is applied before the limit',
    async () => {
      expect(await search({ validAt: NOW, knownAt: NOW }, 1)).toEqual(['pg16']);
    },
  );
  cases.test(
    'V2: as of 2026-02-01, known at now, with a limit of 1, the vector lane returns the ended fact',
    async () => {
      expect(await search({ validAt: at('2026-02-01'), knownAt: NOW }, 1)).toEqual(['pg14-ended']);
    },
  );
  cases.test('V3: as of now, known at now, the nearer fact comes first', async () => {
    expect(await search({ validAt: NOW, knownAt: NOW }, 10)).toEqual(['pg16', 'node22']);
  });
  cases.test('V4: the vector lane returns nothing from the other namespace', async () => {
    expect(await search({ validAt: NOW, knownAt: NOW }, 10, OTHER_PLACE.namespace)).toEqual([
      'other-pg16',
      'other-node22',
    ]);
    expect((await search({ validAt: NOW, knownAt: NOW }, 10)).every((id) => !id.startsWith('other-'))).toBe(
      true,
    );
  });
  cases.test('V5: a query vector of the wrong size returns invalid_input', async () => {
    const found = await cases.store().searchFactsByVector({
      namespace: NAMESPACE,
      vector: new Float32Array([1, 0]),
      time: { validAt: NOW, knownAt: NOW },
      limit: 5,
      access: null,
    });
    expect(found.ok ? null : found.error.code).toBe('invalid_input');
  });
  cases.test(
    'V6: a commit with a vector of another size returns embedding_model_mismatch and changes nothing',
    async () => {
      const before = await listFactIds(cases.store(), 'all');
      const result = await cases.store().commit(
        changeSet('op-v6', '2026-06-01', [
          recordFact(fact('f-x', 'has_note', 'x', { createdAt: at('2026-06-01') }), {
            embedding: new Float32Array([1, 0]),
            singleValued: false,
          }),
        ]),
      );
      expect(result.ok ? null : result.error.code).toBe('embedding_model_mismatch');
      expect(await listFactIds(cases.store(), 'all')).toEqual(before);
    },
  );
  return cases.count();
}

/**
 * Registers the contract cases for one MemoryStore. `createStore` returns a new, empty store;
 * each case gets its own and closes it. Returns how many cases each group registered, so a
 * test can show that a group left out of the options registers none.
 */
export function describeMemoryStoreContract(
  name: string,
  createStore: () => Promise<MemoryStore>,
  options: ContractOptions = {},
): Readonly<Record<ContractGroup, number>> {
  const groups = options.groups ?? CONTRACT_GROUPS;
  const registered: Record<ContractGroup, number> = {
    'time, reads, commit and refusals': 0,
    'single-value rule and namespaces': 0,
    'keyword lane': 0,
    'vector lane': 0,
  };
  // A describe block with no test in it is an error, so nothing is registered for no groups.
  if (groups.length === 0) return registered;
  describe(`MemoryStore contract: ${name}`, () => {
    if (groups.includes('time, reads, commit and refusals')) {
      describe('time, reads, commit and refusals', () => {
        registered['time, reads, commit and refusals'] = registerTimeReadsCommitAndRefusals(createStore);
      });
    }
    if (groups.includes('single-value rule and namespaces')) {
      describe('single-value rule and namespaces', () => {
        registered['single-value rule and namespaces'] = registerSingleValueRuleAndNamespaces(
          createStore,
          options.openTwoStoresOnOneFile,
        );
      });
    }
    if (groups.includes('keyword lane')) {
      describe('keyword lane', () => {
        registered['keyword lane'] = registerKeywordLane(createStore);
      });
    }
    if (groups.includes('vector lane')) {
      describe('vector lane', () => {
        registered['vector lane'] = registerVectorLane(createStore);
      });
    }
  });
  return registered;
}
