// The customer support scenarios of FL-151, on both stores, about an invented company. The model's
// answers are in each file and were written by hand (Q-98); the conflict judge runs with its real
// rules on them. Each scenario is one test per store; the last prints the report and checks the
// two rates over the whole set.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { customerSupportDomain } from '@kronomind/adapters';
import { createScriptedLlm } from '@kronomind/core';
import { judgeConflicts } from '@kronomind/maintenance';
import { afterAll, describe, expect, it } from 'vitest';
import { openThrowawayPostgresStore, POSTGRES_TEST_URL } from './open-throwaway-postgres-store.ts';
import { runScenario, type ScenarioResult } from './run-scenario.ts';
import {
  CUSTOMER_SUPPORT_SCENARIOS_DIRECTORY,
  listScriptedAnswers,
  loadScenarios,
  type Scenario,
} from './scenario.ts';
import {
  formatScenarioReport,
  measureFalseInvalidationRate,
  measureStalenessRate,
} from './scenario-metrics.ts';

/** The five cases agreed for EPIC-20, by the start of their names. */
const CASES = ['Refund terms', 'Wrong answer', 'Release note', 'Customer moves', 'Erasure'] as const;

const scenarios = loadScenarios(CUSTOMER_SUPPORT_SCENARIOS_DIRECTORY, customerSupportDomain);
if (!scenarios.ok) throw new Error(scenarios.error.message);

const dropSchemas: (() => Promise<void>)[] = [];
afterAll(async () => {
  for (const dropSchema of dropSchemas.splice(0)) await dropSchema();
});

/** Runs a scenario on its own scripted answers, on Postgres when asked, else on SQLite. */
function run(scenario: Scenario, onPostgres: boolean): Promise<ScenarioResult> {
  const llm = createScriptedLlm(listScriptedAnswers(scenario));
  const options = {
    llm,
    judge: (input: Parameters<typeof judgeConflicts>[1]) => judgeConflicts({ llm }, input),
    domain: customerSupportDomain,
  };
  if (!onPostgres) return runScenario(scenario, options);
  return runScenario(scenario, {
    ...options,
    openStore: async (model) => {
      const opened = await openThrowawayPostgresStore('support', model);
      dropSchemas.push(opened.dropSchema);
      return opened.store;
    },
  });
}

describe('the customer support scenario files', () => {
  it('cover the five cases, one file each', () => {
    const names = scenarios.value.map(({ scenario }) => scenario.name);

    expect(CASES.map((covered) => names.filter((name) => name.startsWith(`${covered}:`)).length)).toEqual(
      CASES.map(() => 1),
    );
    expect(names).toHaveLength(CASES.length);
  });

  it('say they hold invented data and hand-written answers, and name customers by number only', () => {
    for (const file of readdirSync(CUSTOMER_SUPPORT_SCENARIOS_DIRECTORY)) {
      const text = readFileSync(join(CUSTOMER_SUPPORT_SCENARIOS_DIRECTORY, file), 'utf8');
      const customers = [...text.matchAll(/type: customer, name: ([^ }]+)/gu)].map((match) => match[1]);

      expect(text.startsWith('# INVENTED DATA.'), file).toBe(true);
      expect(text, file).toContain('written by hand, not by a model');
      expect(
        customers.filter((customer) => !/^Customer\/C-\d+$/u.test(customer ?? '')),
        file,
      ).toEqual([]);
    }
  });
});

describe('the customer support scenarios', () => {
  const runs: { file: string; result: ScenarioResult }[] = [];
  for (const { file, scenario } of scenarios.value) {
    it(`passes: ${scenario.name}`, async () => {
      const result = await run(scenario, false);
      runs.push({ file, result });

      expect(result.passed, formatScenarioReport([{ file, result }])).toBe(true);
    });
  }

  it('prints the report, with no stale answer and no false invalidation over the whole set', () => {
    console.info(`Customer support scenarios, invented data:\n${formatScenarioReport(runs)}`);
    const results = runs.map((entry) => entry.result);

    expect(runs).toHaveLength(scenarios.value.length);
    expect(measureStalenessRate(results).count).toBe(0);
    expect(measureFalseInvalidationRate(results).count).toBe(0);
  });
});

describe.skipIf(POSTGRES_TEST_URL === null)('the customer support scenarios on Postgres', () => {
  for (const { file, scenario } of scenarios.value) {
    it(`passes: ${scenario.name}`, async () => {
      const result = await run(scenario, true);

      expect(result.passed, formatScenarioReport([{ file, result }])).toBe(true);
    });
  }
});
