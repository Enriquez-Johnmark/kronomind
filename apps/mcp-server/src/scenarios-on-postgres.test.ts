// FL-130: the timeline scenarios give the same results on the Postgres store as on SQLite. Each
// scenario runs twice from the same recordings, on a new SQLite database and on a new Postgres
// schema, and the two results must be equal. Run only when KRONOMIND_TEST_POSTGRES_URL names a
// database; no network and no API key.
import { softwareDevelopmentDomain } from '@kronomind/adapters';
import { afterAll, describe, expect, it } from 'vitest';
import { openThrowawayPostgresStore, POSTGRES_TEST_URL } from '../evals/open-throwaway-postgres-store.ts';
import { createScenarioLlm } from '../evals/create-scenario-llm.ts';
import { runScenario, type ScenarioResult } from '../evals/run-scenario.ts';
import { loadScenarios, type Scenario, SCENARIOS_DIRECTORY } from '../evals/scenario.ts';
import { DEFAULT_LLM_MODELS } from './create-anthropic-llm-client.ts';

const dropSchemas: (() => Promise<void>)[] = [];

const scenarios = loadScenarios(SCENARIOS_DIRECTORY, softwareDevelopmentDomain);
if (!scenarios.ok) throw new Error(scenarios.error.message);

afterAll(async () => {
  for (const dropSchema of dropSchemas.splice(0)) await dropSchema();
});

/** Runs a scenario from its recordings, on Postgres when asked, else on SQLite. */
function run(file: string, scenario: Scenario, onPostgres: boolean): Promise<ScenarioResult> {
  const { llm, judge } = createScenarioLlm({
    file,
    extractionModel: DEFAULT_LLM_MODELS.extraction,
    judgeModel: DEFAULT_LLM_MODELS.conflict_detection,
  });
  const options = { llm, judge, domain: softwareDevelopmentDomain };
  if (!onPostgres) return runScenario(scenario, options);
  return runScenario(scenario, {
    ...options,
    openStore: async (model) => {
      const opened = await openThrowawayPostgresStore('scenario', model);
      dropSchemas.push(opened.dropSchema);
      return opened.store;
    },
  });
}

describe.skipIf(POSTGRES_TEST_URL === null)('the timeline scenarios on Postgres', () => {
  for (const { file, scenario } of scenarios.value) {
    it(`gives the same result as on SQLite: ${scenario.name}`, async () => {
      const onSqlite = await run(file, scenario, false);
      const onPostgres = await run(file, scenario, true);

      expect(onPostgres).toEqual(onSqlite);
    });
  }
});
