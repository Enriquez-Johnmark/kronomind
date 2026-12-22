// FL-142, ADR 0043: the route that remembers a version of a patient document. Every patient,
// letter and value below is invented; Kronomind is not ready for patient data. The extractor's
// and the judge's answers are scripted, written by hand, not recorded from a model (Q-96).
import { createHash } from 'node:crypto';
import { healthcareDomain } from '@kronomind/adapters';
import {
  type Caller,
  type ConflictJudge,
  createTestDeps,
  digestToken,
  type MemoryStore,
  parseDateInput,
  type Timestamp,
} from '@kronomind/core';
import { createAnthropicLlmClient, DEFAULT_LLM_MODELS } from '@kronomind/llm';
import { FactHistoryOutputSchema } from '@kronomind/transport-json';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createApi } from './create-api.ts';

const NAMESPACE = 'clinic:invented';
const TOKEN = `kmt_${'D'.repeat(43)}`;
const PATIENT = { type: 'patient', name: 'Patient/invented-a' } as const;
const SERIES = { type: 'measurement', name: 'Patient/invented-a HbA1c' } as const;

function at(date: string): Timestamp {
  const parsed = parseDateInput(date);
  if (!parsed.ok) throw new Error(parsed.error.message);
  return parsed.value;
}

/** What the extractor is scripted to read from a letter: an HbA1c from a date, and its series. */
function scriptedExtraction(value: string, from: string) {
  return {
    facts: [
      {
        subject: SERIES,
        predicate: 'measured_as',
        object: { value: `${value} %` },
        statement: `The HbA1c of Invented Patient A was ${value} %.`,
        confidence: 0.9,
        valid_from: from,
        valid_to: null,
      },
      {
        subject: SERIES,
        predicate: 'measurement_of',
        object: PATIENT,
        statement: 'HbA1c results of Invented Patient A.',
        confidence: 0.9,
        valid_from: null,
        valid_to: null,
      },
    ],
  };
}

/** A judge scripted to call every conflict a succession on the given day. */
const successionOn =
  (day: string): ConflictJudge =>
  () =>
    Promise.resolve({ ok: true, value: [{ kind: 'succession', changedAt: at(day) }] });

const LETTER_V1 = 'INVENTED DATA. Care summary for Invented Patient A, version 1. HbA1c 6.8 % on 2026-01-10.';
const LETTER_V2 = 'INVENTED DATA. Care summary for Invented Patient A, version 2. HbA1c 7.4 % on 2026-04-01.';

async function storeCaller(store: MemoryStore): Promise<Caller> {
  const createdAt = at('2026-01-01');
  const caller: Caller = {
    id: 'c-worker',
    namespace: NAMESPACE,
    name: 'Invented document worker',
    accessLabels: [],
    canApprove: false,
    createdAt,
    revokedAt: null,
  };
  const token = {
    id: 't-worker',
    callerId: caller.id,
    namespace: NAMESPACE,
    digest: await digestToken(TOKEN),
    createdAt,
    revokedAt: null,
  };
  const created = await store.createCaller({ caller, token });
  if (!created.ok) throw new Error(created.error.message);
  return caller;
}

/** An API on the healthcare domain whose LLM gives the scripted extractions, in order. */
async function createSession(options: {
  readonly extractions: readonly unknown[];
  readonly judge?: ConflictJudge;
  readonly withoutKey?: boolean;
}) {
  const scripted = createTestDeps({
    now: '2026-05-02',
    domain: healthcareDomain,
    llmResponses: options.extractions,
  });
  // The real client built with no key, as the API's composition root builds it then: it fails
  // every call without sending a request.
  const withoutKey = createAnthropicLlmClient({
    apiKey: null,
    models: DEFAULT_LLM_MODELS,
    logUsage: () => {},
    sendMessage: () => Promise.reject(new Error('No request may be sent without a key.')),
  });
  const deps = options.withoutKey === true ? { ...scripted, llm: withoutKey } : scripted;
  await storeCaller(deps.store);
  const app = createApi({
    ...deps,
    ...(options.judge === undefined ? {} : { judge: options.judge }),
    log: () => {},
  });
  const send = (method: 'GET' | 'POST', rest: string, body?: unknown) =>
    app.request(`/n/${encodeURIComponent(NAMESPACE)}/${rest}`, {
      method,
      headers: {
        authorization: `Bearer ${TOKEN}`,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  const post = (text: string, fields: Record<string, unknown> = {}) =>
    send('POST', 'documents', {
      text,
      locator: 'invented-clinic/care-summary/invented-a',
      version: '1',
      kind: 'document',
      ...fields,
    });
  return { store: deps.store, send, post };
}

const RememberedSchema = z.object({
  facts: z.array(z.object({ fact_id: z.string(), statement: z.string() })),
  skipped: z.array(z.object({ reason: z.string(), proposal_id: z.string().nullable() })),
});

async function codeOf(response: Response): Promise<string> {
  return z.object({ error: z.object({ code: z.string() }) }).parse(await response.json()).error.code;
}

describe('POST documents', () => {
  it('records the version as one source, with its locator, version, kind, text and content hash', async () => {
    const session = await createSession({ extractions: [scriptedExtraction('6.8', '2026-01-10')] });

    const response = await session.post(LETTER_V1);
    const body = RememberedSchema.parse(await response.json());
    const first = await session.store.getFact({
      namespace: NAMESPACE,
      factId: body.facts[0]?.fact_id ?? '',
      access: null,
    });

    expect(response.status).toBe(201);
    expect(
      first.ok &&
        first.value?.sources.map(({ kind, locator, version, content, contentHash }) => ({
          kind,
          locator,
          version,
          content,
          contentHash,
        })),
    ).toEqual([
      {
        kind: 'document',
        locator: 'invented-clinic/care-summary/invented-a',
        version: '1',
        content: LETTER_V1,
        contentHash: createHash('sha256').update(LETTER_V1).digest('hex'),
      },
    ]);
  });

  it('answers a changed value as a proposal under human_approval, and records no fact for it', async () => {
    const session = await createSession({
      extractions: [scriptedExtraction('6.8', '2026-01-10'), scriptedExtraction('7.4', '2026-04-01')],
      judge: successionOn('2026-04-01'),
    });
    await session.post(LETTER_V1);

    const response = await session.post(LETTER_V2, { version: '2' });
    const body = RememberedSchema.parse(await response.json());

    expect(body.skipped.map((skipped) => skipped.reason)).toEqual(['proposal_stored']);
    expect(body.facts.map((fact) => fact.statement)).toEqual(['HbA1c results of Invented Patient A.']);
    expect(body.skipped[0]?.proposal_id).toEqual(expect.any(String));
  });

  it('answers 400 for a text longer than 20,000 characters', async () => {
    const session = await createSession({ extractions: [] });

    const response = await session.post('x'.repeat(20_001));

    expect([response.status, await codeOf(response)]).toEqual([400, 'invalid_input']);
  });

  it('answers 400 for a kind other than document or scanned_document', async () => {
    const session = await createSession({ extractions: [] });

    const response = await session.post(LETTER_V1, { kind: 'agent_note' });

    expect([response.status, await codeOf(response)]).toEqual([400, 'invalid_input']);
  });

  it('names the caller in the history of every fact it records', async () => {
    const session = await createSession({ extractions: [scriptedExtraction('6.8', '2026-01-10')] });
    const body = RememberedSchema.parse(await (await session.post(LETTER_V1)).json());

    const callers = [];
    for (const fact of body.facts) {
      const history = FactHistoryOutputSchema.parse(
        await (await session.send('GET', `facts/${encodeURIComponent(fact.fact_id)}/history`)).json(),
      );
      callers.push(history.entries[0]?.changes.map((change) => change.caller_id));
    }

    expect(callers).toEqual([['c-worker'], ['c-worker']]);
  });

  it('answers 500 llm_failed when the API has no Anthropic key', async () => {
    const session = await createSession({ extractions: [], withoutKey: true });

    const response = await session.post(LETTER_V1);

    expect([response.status, await codeOf(response)]).toEqual([500, 'llm_failed']);
  });
});
