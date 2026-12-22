// The retrieval eval's harness: loads the statements as facts into a new SQLite database and
// asks every question through recall with the given settings. Deterministic: a fixed clock, a
// counting identifier generator, a fixed order and a new database for each run.
import {
  createTestDeps,
  type Domain,
  type Embedder,
  type FactDraft,
  type MemoryStore,
  type NewEntity,
  type OperationDeps,
  recordFacts,
} from '@kronomind/core';
import { DEFAULT_RECALL_SETTINGS, type RecallSettings, recallWithSettings } from '@kronomind/graph-rag';
import { openSqliteMemoryStore } from '@kronomind/storage';
import { QUESTION_GROUPS, type RetrievalCases } from './retrieval-cases.ts';
import { averageScores, type RetrievalScores, scoreQuestion } from './retrieval-metrics.ts';

const NAMESPACE = 'repo:harborlight';
/** The most facts a question's ranking is scored on: MRR@10 reads the first ten. */
const RANKING_LENGTH = 10;

/** An eval-only domain: one multi-valued predicate, so that loading 60 statements causes no conflict. */
export const RETRIEVAL_EVAL_DOMAIN: Domain = {
  name: 'retrieval-eval',
  entityTypes: ['tool', 'component', 'practice', 'team'],
  predicates: [{ name: 'states', description: 'A statement about the subject.', cardinality: 'multi' }],
  extractionInstructions: 'Not used: the retrieval eval records structured facts only.',
  correctionPolicy: 'automatic',
};

export type NamedSettings = { readonly name: string; readonly settings: RecallSettings };

/** The entries of FL-033: the provisional settings, and each of the two first lanes alone. */
/** One variant: lane weights and a fusion constant, with the lane list length of the settings given. */
function variant(vector: number, keyword: number, graph: number, fusionConstant: number): NamedSettings {
  return {
    name: `vector ${vector}, keyword ${keyword}, graph ${graph}, k ${fusionConstant}`,
    settings: { ...DEFAULT_RECALL_SETTINGS, laneWeights: { vector, keyword, graph }, fusionConstant },
  };
}

/**
 * The variants of FL-057, fixed before its first run: each lane alone; vector with keyword at
 * equal weight, at 0.5 and at 0.25; each of those three with the graph lane at 0, 0.25, 0.5 and
 * 1; and every hybrid variant with a fusion constant of 60 and of 1, so that the defaults
 * chosen from them are measured with both.
 */
export const RETRIEVAL_EVAL_SETTINGS: readonly NamedSettings[] = [
  { name: 'vector lane only', settings: variant(1, 0, 0, 60).settings },
  { name: 'keyword lane only', settings: variant(0, 1, 0, 60).settings },
  ...[60, 1].flatMap((fusionConstant) =>
    [1, 0.5, 0.25].flatMap((keyword) =>
      [0, 0.25, 0.5, 1].map((graph) => variant(1, keyword, graph, fusionConstant)),
    ),
  ),
];

export type RetrievalRow = {
  readonly settings: string;
  /** 'all' or one of the question groups. */
  readonly group: string;
  readonly questions: number;
  readonly scores: RetrievalScores;
};

function entityOf(named: { readonly type: string; readonly name: string }): NewEntity {
  return { id: `e-${named.type}-${named.name.replaceAll(/[^a-z0-9]+/g, '-')}`, ...named };
}

/** Opens a new, empty store for one measurement: a SQLite database in memory unless another is given. */
export type OpenEvalStore = (model: {
  embeddingModel: string;
  embeddingDimensions: number;
}) => Promise<MemoryStore>;

/** A new SQLite database in memory, the store the eval measures unless it is given another. */
async function openSqliteInMemory(model: { embeddingModel: string; embeddingDimensions: number }) {
  const opened = openSqliteMemoryStore({ path: ':memory:', ...model });
  if (!opened.ok) throw new Error(opened.error.message);
  return opened.value;
}

/** A memory loaded with every statement of the cases. Returns it with the fact of each statement. */
export async function loadStatements(
  embedder: Embedder,
  cases: RetrievalCases,
  openStore: OpenEvalStore = openSqliteInMemory,
): Promise<{ readonly deps: OperationDeps; readonly statementOfFact: ReadonlyMap<string, string> }> {
  const store: MemoryStore = await openStore({
    embeddingModel: embedder.model,
    embeddingDimensions: embedder.dimensions,
  });
  const deps: OperationDeps = {
    ...createTestDeps({ now: '2026-01-10', domain: RETRIEVAL_EVAL_DOMAIN, store }),
    embedder,
  };

  const drafts: FactDraft[] = cases.statements.map((statement) => {
    const subject = entityOf(statement.subject);
    const object = statement.object === null ? null : entityOf(statement.object);
    return {
      fact: {
        subjectEntityId: subject.id,
        predicate: 'states',
        object:
          object === null
            ? { kind: 'value', value: statement.text }
            : { kind: 'entity', entityId: object.id },
        statement: statement.text,
        confidence: 1,
        validFrom: null,
        validTo: null,
      },
      newEntities: object === null ? [subject] : [subject, object],
    };
  });
  const recorded = await recordFacts(deps, {
    namespace: NAMESPACE,
    trigger: 'agent',
    reasonCode: 'stated',
    source: {
      kind: 'agent_note',
      locator: null,
      version: null,
      content: 'The Harborlight statements of the embedding spike.',
      observedAt: deps.now(),
    },
    drafts,
    restatedFactIds: [],
  });
  if (!recorded.ok) throw new Error(recorded.error.message);
  const statementOfFact = new Map(
    recorded.value.factIds.map((factId, index) => [factId, cases.statements[index]?.id ?? '']),
  );
  return { deps, statementOfFact };
}

/** Asks one question with the given settings and returns the statements of the facts, best first. */
export async function rankStatements(
  memory: Awaited<ReturnType<typeof loadStatements>>,
  question: string,
  settings: RecallSettings,
): Promise<string[]> {
  const recalled = await recallWithSettings(
    memory.deps,
    { namespace: NAMESPACE, question, validAt: null, knownAt: null, limit: RANKING_LENGTH },
    settings,
  );
  if (!recalled.ok) throw new Error(recalled.error.message);
  return recalled.value.facts.map(({ fact }) => memory.statementOfFact.get(fact.id) ?? fact.id);
}

/**
 * Measures each named setting on a new database, SQLite unless another store is given (FL-130):
 * the three metrics over all questions and per group.
 */
export async function measureRetrieval(
  embedder: Embedder,
  cases: RetrievalCases,
  entries: readonly NamedSettings[],
  openStore?: OpenEvalStore,
): Promise<readonly RetrievalRow[]> {
  const rows: RetrievalRow[] = [];
  for (const entry of entries) {
    const memory = await loadStatements(embedder, cases, openStore);
    const scored: { readonly group: string; readonly scores: RetrievalScores }[] = [];
    for (const query of cases.queries) {
      const ranking = await rankStatements(memory, query.text, entry.settings);
      scored.push({ group: query.group, scores: scoreQuestion(ranking, query.relevant) });
    }
    await memory.deps.store.close();
    for (const group of ['all', ...QUESTION_GROUPS]) {
      const inGroup = scored.filter((one) => group === 'all' || one.group === group);
      rows.push({
        settings: entry.name,
        group,
        questions: inGroup.length,
        scores: averageScores(inGroup.map((one) => one.scores)),
      });
    }
  }
  return rows;
}

/** The rows as a Markdown table, numbers to three decimals. */
export function formatRetrievalTable(rows: readonly RetrievalRow[]): string {
  const lines = [
    '| Settings | Questions | Group | recall@1 | recall@5 | MRR@10 |',
    '|---|---|---|---|---|---|',
    ...rows.map(
      (row) =>
        `| ${row.settings} | ${row.questions} | ${row.group} | ${row.scores.recallAt1.toFixed(3)} | ${row.scores.recallAt5.toFixed(3)} | ${row.scores.mrrAt10.toFixed(3)} |`,
    ),
  ];
  return lines.join('\n');
}
