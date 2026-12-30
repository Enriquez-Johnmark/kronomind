// One text through `remember` on empty memory of a domain, for the measurements of a real model
// (FL-152, FL-161).
import { createTestDeps, type Domain, type FactWithSources, type LlmClient } from '@kronomind/core';
import { remember } from '@kronomind/graph-rag';
import type { ReadFact } from './compare-read-facts.ts';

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

/** The facts read from a text, or null and why when reading it failed. */
export async function readFactsOfText(
  given: {
    readonly text: string;
    /** When the text is taken to be written. */
    readonly observedAt: string;
    readonly timeZone?: string | undefined;
  },
  deps: { readonly domain: Domain; readonly llm: LlmClient },
): Promise<{ readonly read: readonly ReadFact[] | null; readonly failure?: string }> {
  const remembered = await remember(
    {
      ...createTestDeps({ now: given.observedAt }),
      ...deps,
      ...(given.timeZone === undefined ? {} : { timeZone: given.timeZone }),
    },
    {
      namespace: 'eval:texts',
      text: given.text,
      source: { kind: 'agent_note', locator: null, version: null },
      trigger: 'agent',
    },
  );
  return remembered.ok
    ? { read: remembered.value.facts.map(toReadFact) }
    : { read: null, failure: remembered.error.message };
}
