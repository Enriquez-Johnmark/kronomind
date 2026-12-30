// The due list over MCP and in the maintenance run (FL-159). Everyone and everything is invented.
import { KNOWN_DOMAINS, personalBusinessDomain } from '@kronomind/adapters';
import { createTestDeps, type Domain, mergeEntities, type MemoryStore } from '@kronomind/core';
import { recordStructuredFacts, type StructuredFactInput } from '@kronomind/graph-rag';
import { openSqliteMemoryStore } from '@kronomind/storage';
import { describe, expect, it } from 'vitest';
import { createGitRepositoryReader } from './create-git-repository-reader.ts';
import { chooseTools, KRONOMIND_TOOLS } from './kronomind-tools.ts';
import { buildMaintenanceJobs } from './maintenance-jobs.ts';
import { connectInProcess, TEST_NAMESPACE, UNREACHABLE_LLM } from './testing/connect-in-process.ts';
import { factRows } from './testing/maintenance-fixture.ts';

function openStore(): MemoryStore {
  const { embedder } = createTestDeps();
  const opened = openSqliteMemoryStore({
    path: ':memory:',
    embeddingModel: embedder.model,
    embeddingDimensions: embedder.dimensions,
  });
  if (!opened.ok) throw new Error(opened.error.message);
  return opened.value;
}

const about = (
  name: string,
  predicate: string,
  object: StructuredFactInput['object'],
): StructuredFactInput => ({
  subject: { type: 'commitment', name },
  predicate,
  object,
  statement: `${name}: ${predicate}.`,
  confidence: 1,
  validFrom: null,
  validTo: null,
});
const due = (name: string, day: string) => about(name, 'due_on', { kind: 'value', value: day });

/** A store of invented commitments, recorded on 1 January 2027. */
async function rememberCommitments(store: MemoryStore) {
  const deps = createTestDeps({ now: '2027-01-01', store, domain: personalBusinessDomain });
  const recorded = await recordStructuredFacts(deps, {
    namespace: TEST_NAMESPACE,
    source: { kind: 'agent_note', locator: null, version: null },
    trigger: 'agent',
    facts: [
      due('Northwind website quote', '2027-01-04'),
      due('Contoso contract draft', '2027-01-08'),
      about('Fabrikam call', 'promised_to', { kind: 'entity', type: 'person', name: 'Ben Okafor' }),
      due('Contoso invoice', '2027-01-02'),
      about('Contoso invoice', 'has_status', { kind: 'value', value: 'done' }),
    ],
  });
  if (!recorded.ok) throw new Error(recorded.error.message);
  return { deps, facts: recorded.value.facts };
}

describe('the tool list_due', () => {
  it('is offered by a server whose domain has a due list, and by no other', () => {
    for (const domain of KNOWN_DOMAINS) {
      const isListed = chooseTools(domain).length === KRONOMIND_TOOLS.length + 1;
      expect(isListed, domain.name).toBe(domain === personalBusinessDomain);
    }
    expect(chooseTools(personalBusinessDomain).slice(0, KRONOMIND_TOOLS.length)).toEqual(KRONOMIND_TOOLS);
  });

  it('answers with what is due and late and what has no day, is read-only, and refuses what is not a day', async () => {
    const store = openStore();
    await rememberCommitments(store);
    const client = await connectInProcess({
      tools: chooseTools(personalBusinessDomain),
      domain: personalBusinessDomain,
      store,
      newId: () => 'unused',
      now: '2027-01-05',
      llm: UNREACHABLE_LLM,
    });
    const { tools } = await client.listTools();
    const listed = await client.callTool({ name: 'list_due', arguments: { until: '2027-01-08' } });
    const refused = await client.callTool({ name: 'list_due', arguments: { until: 'Friday' } });
    await client.close();

    const tool = tools.find(({ name }) => name === 'list_due');
    expect(tool?.annotations).toEqual({ readOnlyHint: true, openWorldHint: false });
    expect(tool?.description).toContain('every unfinished commitment');
    expect(listed.structuredContent).toMatchObject({
      today: '2027-01-05',
      until: '2027-01-08',
      due: [
        { name: 'Northwind website quote', due_on: '2027-01-04', is_late: true },
        { name: 'Contoso contract draft', due_on: '2027-01-08', is_late: false },
      ],
      undated: [{ name: 'Fabrikam call', facts: [{ predicate: 'promised_to' }] }],
    });
    expect(refused.isError).toBe(true);
    expect(JSON.stringify(refused.content)).toContain('invalid_input');
  });

  it('lists two commitments that were merged as one, with the facts of both', async () => {
    const store = openStore();
    const { deps, facts } = await rememberCommitments(store);
    const idOf = (name: string) => facts.find(({ subject }) => subject.name === name)?.subject.id ?? '';
    const merged = await mergeEntities(deps, {
      namespace: TEST_NAMESPACE,
      trigger: 'person',
      reasonCode: 'same_entity',
      fromEntityId: idOf('Fabrikam call'),
      intoEntityId: idOf('Contoso contract draft'),
    });
    if (!merged.ok) throw new Error(merged.error.message);
    const client = await connectInProcess({
      tools: chooseTools(personalBusinessDomain),
      domain: personalBusinessDomain,
      store,
      newId: () => 'unused',
      now: '2027-01-08',
      llm: UNREACHABLE_LLM,
    });
    const listed = await client.callTool({ name: 'list_due', arguments: {} });
    await client.close();

    expect(listed.structuredContent).toMatchObject({
      due: [{ name: 'Northwind website quote' }, { name: 'Contoso contract draft' }],
      undated: [],
    });
    const { due: items } = listed.structuredContent as { due: { facts: { predicate: string }[] }[] };
    expect(items[1]?.facts.map(({ predicate }) => predicate).sort()).toEqual(['due_on', 'promised_to']);
  });
});

/** The maintenance jobs of a domain on 5 January 2027. Only the one a test names is run. */
function jobsOf(domain: Domain, store: MemoryStore) {
  const deps = createTestDeps({ now: '2027-01-05', store, domain });
  return buildMaintenanceJobs({
    ...deps,
    namespace: TEST_NAMESPACE,
    repository: createGitRepositoryReader(process.cwd()),
    archiveAfterDays: 180,
    timeZone: 'UTC',
    llm: null,
  });
}

describe('the late report of the maintenance run', () => {
  it('flags each late commitment, and changes nothing', async () => {
    const store = openStore();
    const { facts } = await rememberCommitments(store);
    const before = await factRows(store);

    const job = jobsOf(personalBusinessDomain, store).find(({ name }) => name === 'report_late_entities');
    const report = await job?.run();

    const quote = facts.find(({ subject }) => subject.name === 'Northwind website quote');
    expect(report?.ok && report.value).toMatchObject({ examined: 3, changed: 0, flagged: 1 });
    expect(report?.ok && report.value.flaggedItems).toEqual([
      { id: quote?.subject.id, reason: 'late: due on 2027-01-04' },
    ]);
    expect(await factRows(store)).toEqual(before);
  });

  it('is part of a run only under a domain with a due list', () => {
    for (const domain of KNOWN_DOMAINS) {
      const names = jobsOf(domain, openStore()).map(({ name }) => name);
      expect(names.includes('report_late_entities'), domain.name).toBe(domain === personalBusinessDomain);
    }
  });
});
