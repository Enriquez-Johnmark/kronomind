// One run over the support texts of FL-152: each text goes through `remember` on empty memory of the
// customer support domain, and what it recorded is scored.
import { join } from 'node:path';
import { customerSupportDomain } from '@kronomind/adapters';
import { createTestDeps, type FactWithSources, type LlmClient } from '@kronomind/core';
import { remember } from '@kronomind/graph-rag';
import type { SupportText } from './support-text.ts';
import {
  type ReadFact,
  type SupportReading,
  type SupportScore,
  scoreSupportTexts,
} from './score-support-texts.ts';

/** Where the recordings of the support texts are. */
export const SUPPORT_RECORDINGS_DIRECTORY = join(import.meta.dirname, 'recordings', 'support-texts');

/** The command that records them, named by the error for a missing recording. */
export const SUPPORT_RECORD_COMMAND = 'pnpm --filter @kronomind/mcp-server run record:support-texts';

function toReadFact({ fact, subject, objectEntity }: FactWithSources): ReadFact {
  return {
    subject: { type: subject.type, name: subject.name },
    predicate: fact.predicate,
    object: fact.object.kind === 'value' ? fact.object.value : (objectEntity?.name ?? fact.object.entityId),
    objectIsEntity: fact.object.kind === 'entity',
    statement: fact.statement,
    validFrom: fact.validFrom,
    validTo: fact.validTo,
  };
}

async function readText(text: SupportText, llm: LlmClient): Promise<SupportReading> {
  const deps = { ...createTestDeps({ now: text.observed_at }), domain: customerSupportDomain, llm };
  const remembered = await remember(deps, {
    namespace: 'eval:support-texts',
    text: text.text,
    source: { kind: 'agent_note', locator: null, version: null },
    trigger: 'agent',
  });
  if (!remembered.ok) return { text, read: null, failure: remembered.error.message };
  return { text, read: remembered.value.facts.map(toReadFact) };
}

/** Reads every text once, all at the same time because each has a memory of its own, and scores the run. */
export async function readSupportTexts(texts: readonly SupportText[], llm: LlmClient): Promise<SupportScore> {
  return scoreSupportTexts(await Promise.all(texts.map((text) => readText(text, llm))));
}
