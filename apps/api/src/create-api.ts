import {
  ANNOTATION_KINDS,
  approveEntityMergeProposal,
  approveProposedChange,
  type Caller,
  type ConflictJudge,
  digestToken,
  type Entity,
  type ErrorCode,
  type FeedbackResponder,
  type KronomindError,
  type LlmClient,
  type Namespace,
  NamespaceSchema,
  type OperationDeps,
  rejectEntityMergeProposal,
  rejectProposedChange,
} from '@kronomind/core';
import {
  annotateFact,
  getFactHistory,
  giveFeedback,
  listPendingMergeProposals,
  listPendingProposals,
  recall,
  recordStructuredFacts,
  remember,
} from '@kronomind/graph-rag';
import {
  buildFactInputShape,
  GiveFeedbackInputShape,
  readFactInput,
  readOptionalDate,
  toFactHistoryOutput,
  toFactOutput,
  toGiveFeedbackOutput,
  toRecallOutput,
  REMEMBER_TEXT_LIMIT,
  toRecordedFactOutput,
  toRememberOutput,
} from '@kronomind/transport-json';
import { type Context, Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { z } from 'zod';

/**
 * What the API is built with: the use cases' dependencies but the caller, which each request
 * adds as the caller its token names, and a log for what a person should read.
 */
export type ApiDeps = Omit<OperationDeps, 'caller'> & {
  readonly log: (message: string) => void;
  /** ADR 0043: the client `remember` extracts a document's facts with. With no key, every call fails. */
  readonly llm: LlmClient;
  /** The conflict judge of FL-042; without it, a document's changed value is skipped, not proposed. */
  readonly judge?: ConflictJudge;
  /** FL-147: acts on feedback once it is recorded; without it, feedback is only recorded. */
  readonly feedbackResponder?: FeedbackResponder;
};

type ApiEnv = { Variables: { caller: Caller; namespace: Namespace } };

/** RFC 6750 §2.1: "Bearer", one or more spaces, and a b64token. */
const BEARER = /^Bearer +([A-Za-z0-9\-._~+/]+=*)$/u;
const REALM = 'Bearer realm="kronomind"';
/** A request body larger than this is refused with 413, so one request cannot fill memory. */
const BODY_LIMIT_BYTES = 1024 * 1024;
const DEFAULT_LIMIT = 10;

/** The HTTP status each error code is answered with. */
function statusOf(code: ErrorCode): 400 | 403 | 404 | 409 | 500 {
  switch (code) {
    case 'invalid_input':
      return 400;
    case 'not_found':
      return 404;
    case 'forbidden':
      return 403;
    case 'already_invalidated':
    case 'already_exists':
    case 'conflict':
      return 409;
    case 'embedding_model_mismatch':
    case 'storage_failed':
    case 'llm_failed':
    case 'embedding_failed':
      return 500;
    default: {
      const unhandled: never = code;
      throw new Error(`Unhandled error code: ${String(unhandled)}`);
    }
  }
}

function answerError(c: Context<ApiEnv>, error: Pick<KronomindError, 'code' | 'message'>) {
  return c.json({ error: { code: error.code, message: error.message } }, statusOf(error.code));
}

/**
 * ADR 0030 and RFC 6750 §3: a request with no credentials gets a challenge with no error code;
 * one whose token is malformed, unknown, revoked, or not a caller of the namespace in its path
 * gets `invalid_token`. Neither reaches a use case.
 */
function refuse(c: Context<ApiEnv>, withToken: boolean) {
  c.header('WWW-Authenticate', withToken ? `${REALM}, error="invalid_token"` : REALM);
  return c.json(
    {
      error: {
        code: 'unauthorized',
        message: withToken ? 'The token is not valid here.' : 'A bearer token is required.',
      },
    },
    401,
  );
}

/**
 * Records that recall returned these facts, without waiting for it, as the MCP `recall` tool does
 * (FL-055): archiving relies on it. A failure is logged and dropped; usage is bookkeeping.
 */
function recordUsage(deps: ApiDeps, namespace: Namespace, factIds: readonly string[]): void {
  if (factIds.length === 0) return;
  const logFailure = (reason: string) => deps.log(`The usage of recalled facts was not recorded: ${reason}`);
  void deps.store.recordFactUsage({ namespace, factIds, recalledAt: deps.now() }).then(
    (written) => {
      if (!written.ok) logFailure(written.error.code);
    },
    (cause: unknown) => logFailure(cause instanceof Error ? cause.message : String(cause)),
  );
}

/** ADR 0043: the text of one version of a patient document, and how it was read. */
const RememberDocumentBodySchema = z.object({
  text: z.string().min(1).max(REMEMBER_TEXT_LIMIT),
  locator: z.string().min(1),
  version: z.string().min(1),
  kind: z.enum(['document', 'scanned_document']),
  // FL-108: one of the caller's own access labels; left out, the source is open.
  access_label: z.string().min(1).optional(),
});

const RecordFactBodySchema = (deps: ApiDeps) =>
  z.object({
    fact: z.object(buildFactInputShape(deps.domain)),
    source: z.object({
      kind: z.string().min(1),
      locator: z.string().min(1).nullable().default(null),
      version: z.string().min(1).nullable().default(null),
      // FL-108: one of the caller's own access labels, checked by recordStructuredFacts; left out, the source is open.
      access_label: z.string().min(1).optional(),
    }),
  });

/**
 * Records a refused request in the read log (ADR 0032). The request is refused whether or not
 * the record is written, so a failure is logged and the answer stays 401.
 */
async function recordRefusal(deps: ApiDeps, namespace: Namespace): Promise<void> {
  const recorded = await deps.store.recordRead({
    id: deps.newId(),
    namespace,
    callerId: null,
    readAt: deps.now(),
    kind: 'refused',
    outcome: 'unauthorized',
    factIds: [],
  });
  if (!recorded.ok) deps.log(`A refused request was not recorded: ${recorded.error.message}`);
}

/** FL-116, ADR 0036: an annotation as a caller gives it. */
const AnnotateBodySchema = z.object({ kind: z.enum(ANNOTATION_KINDS), text: z.string() });

/** FL-147: feedback as a caller gives it, the same as the MCP tool's input but for the fact, which the path names. */
const GiveFeedbackBodySchema = z.object(GiveFeedbackInputShape);

/** The dependencies of one request: the API's, with the access labels of the caller making it (ADR 0031). */
function forCaller(deps: ApiDeps, caller: Caller): OperationDeps {
  return { ...deps, caller };
}

/**
 * The HTTP API of FL-107, as a Hono app: every route is under `/n/:namespace/`, and every
 * request names a caller of that namespace with a bearer token (ADR 0030). Each route translates
 * its input, calls one use case, and translates the result into the JSON the MCP tools return
 * (`@kronomind/transport-json`). Each request reads with its caller's access labels (ADR 0031,
 * FL-108); each read, and each refused request, is recorded in the read log (ADR 0032, FL-109).
 */
export function createApi(deps: ApiDeps): Hono<ApiEnv> {
  const app = new Hono<ApiEnv>();

  app.use('/n/:namespace/*', async (c, next) => {
    const namespace = NamespaceSchema.safeParse(c.req.param('namespace'));
    // ADR 0032 and 0033: a refused request is recorded with no caller, in the namespace it named.
    const refuseAndRecord = async (withToken: boolean) => {
      if (namespace.success) await recordRefusal(deps, namespace.data);
      return refuse(c, withToken);
    };
    const header = c.req.header('authorization');
    if (header === undefined) return refuseAndRecord(false);
    const token = BEARER.exec(header)?.[1];
    if (token === undefined || !namespace.success) return refuseAndRecord(true);
    const found = await deps.store.findCallerByTokenDigest({
      namespace: namespace.data,
      digest: await digestToken(token),
    });
    if (!found.ok) {
      // The requester is not known yet, so the store's own message goes to the log, not to them.
      deps.log(`The token could not be checked: ${found.error.message}`);
      return answerError(c, { code: 'storage_failed', message: 'The request could not be checked.' });
    }
    if (found.value === null) return refuseAndRecord(true);
    c.set('caller', found.value);
    c.set('namespace', namespace.data);
    return next();
  });
  app.use('/n/:namespace/*', bodyLimit({ maxSize: BODY_LIMIT_BYTES }));

  app.get('/n/:namespace/recall', async (c) => {
    const validAt = readOptionalDate('as_of', c.req.query('as_of'));
    if (!validAt.ok) return answerError(c, validAt.error);
    const knownAt = readOptionalDate('known_at', c.req.query('known_at'));
    if (!knownAt.ok) return answerError(c, knownAt.error);
    const limit = z.coerce
      .number()
      .int()
      .min(1)
      .max(100)
      .default(DEFAULT_LIMIT)
      .safeParse(c.req.query('limit'));
    if (!limit.success)
      return answerError(c, {
        code: 'invalid_input',
        message: 'limit must be a whole number from 1 to 100.',
      });
    const recalled = await recall(forCaller(deps, c.get('caller')), {
      namespace: c.get('namespace'),
      question: c.req.query('question') ?? '',
      validAt: validAt.value,
      knownAt: knownAt.value,
      limit: limit.data,
      includeArchived: c.req.query('include_archived') === 'true',
    });
    if (!recalled.ok) return answerError(c, recalled.error);
    recordUsage(
      deps,
      c.get('namespace'),
      recalled.value.facts.map((found) => found.fact.id),
    );
    return c.json(toRecallOutput(recalled.value.facts), 200);
  });

  app.post('/n/:namespace/facts', async (c) => {
    const body = RecordFactBodySchema(deps).safeParse(await c.req.json().catch(() => null));
    if (!body.success) return answerError(c, { code: 'invalid_input', message: z.prettifyError(body.error) });
    const fact = readFactInput(body.data.fact);
    if (!fact.ok) return answerError(c, fact.error);
    const { access_label: accessLabel, ...source } = body.data.source;
    const recorded = await recordStructuredFacts(forCaller(deps, c.get('caller')), {
      namespace: c.get('namespace'),
      facts: [fact.value],
      source: accessLabel === undefined ? source : { ...source, accessLabel },
      trigger: 'agent',
    });
    if (!recorded.ok) return answerError(c, recorded.error);
    const [first] = recorded.value.facts;
    if (first === undefined)
      return answerError(c, { code: 'storage_failed', message: 'No fact was returned.' });
    return c.json({ fact: toRecordedFactOutput(first) }, first.outcome === 'recorded' ? 201 : 200);
  });

  app.post('/n/:namespace/documents', async (c) => {
    const body = RememberDocumentBodySchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return answerError(c, { code: 'invalid_input', message: z.prettifyError(body.error) });
    const { text, access_label: accessLabel, ...source } = body.data;
    const remembered = await remember(
      { ...deps, caller: c.get('caller') },
      {
        namespace: c.get('namespace'),
        text,
        source: accessLabel === undefined ? source : { ...source, accessLabel },
        trigger: 'agent',
      },
    );
    if (!remembered.ok) return answerError(c, remembered.error);
    const isRecorded = remembered.value.facts.some((fact) => fact.outcome === 'recorded');
    return c.json(toRememberOutput(remembered.value), isRecorded ? 201 : 200);
  });

  app.get('/n/:namespace/facts/:factId/history', async (c) => {
    const history = await getFactHistory(forCaller(deps, c.get('caller')), {
      namespace: c.get('namespace'),
      factId: c.req.param('factId'),
    });
    if (!history.ok) return answerError(c, history.error);
    return c.json(toFactHistoryOutput(history.value.entries), 200);
  });

  app.post('/n/:namespace/facts/:factId/feedback', async (c) => {
    const body = GiveFeedbackBodySchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return answerError(c, { code: 'invalid_input', message: z.prettifyError(body.error) });
    const given = await giveFeedback(
      { ...deps, caller: c.get('caller') },
      {
        namespace: c.get('namespace'),
        factId: c.req.param('factId'),
        signal: body.data.signal,
        comment: body.data.comment ?? null,
        trigger: 'agent',
      },
    );
    if (!given.ok) return answerError(c, given.error);
    return c.json(toGiveFeedbackOutput(given.value), 201);
  });

  app.post('/n/:namespace/facts/:factId/annotations', async (c) => {
    const body = AnnotateBodySchema.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return answerError(c, { code: 'invalid_input', message: z.prettifyError(body.error) });
    const annotated = await annotateFact(forCaller(deps, c.get('caller')), {
      namespace: c.get('namespace'),
      trigger: 'agent',
      factId: c.req.param('factId'),
      kind: body.data.kind,
      text: body.data.text,
    });
    if (!annotated.ok) return answerError(c, annotated.error);
    return c.json({ annotation_id: annotated.value.annotationId }, 201);
  });

  app.get('/n/:namespace/proposals', async (c) => {
    const pending = await listPendingProposals(forCaller(deps, c.get('caller')), {
      namespace: c.get('namespace'),
    });
    if (!pending.ok) return answerError(c, pending.error);
    return c.json(
      {
        proposals: pending.value.proposals.map(({ proposal, storedFact }) => ({
          proposal_id: proposal.id,
          kind: proposal.supersession.kind,
          proposed_at: proposal.proposedAt,
          stored_fact: toFactOutput(storedFact),
          new_statement: proposal.newFact?.fact.statement ?? null,
        })),
      },
      200,
    );
  });

  // ADR 0042: a person decides through the API as through the command, with the trigger `person`;
  // core refuses a caller that is not an approver, or whose request made the proposal.
  const decision = (c: Context<ApiEnv>) => ({
    namespace: c.get('namespace'),
    proposalId: c.req.param('proposalId') ?? '',
    trigger: 'person' as const,
  });

  app.post('/n/:namespace/proposals/:proposalId/approve', async (c) => {
    const approved = await approveProposedChange(forCaller(deps, c.get('caller')), decision(c));
    if (!approved.ok) return answerError(c, approved.error);
    return c.json(
      { changed_fact_id: approved.value.changedFactId, new_fact_id: approved.value.newFactId },
      200,
    );
  });

  app.post('/n/:namespace/proposals/:proposalId/reject', async (c) => {
    const rejected = await rejectProposedChange(forCaller(deps, c.get('caller')), decision(c));
    if (!rejected.ok) return answerError(c, rejected.error);
    return c.json({ proposal_id: rejected.value.proposalId, decision: 'rejected' }, 200);
  });

  app.get('/n/:namespace/merge-proposals', async (c) => {
    const pending = await listPendingMergeProposals(forCaller(deps, c.get('caller')), {
      namespace: c.get('namespace'),
    });
    if (!pending.ok) return answerError(c, pending.error);
    const entityOutput = ({ id, type, name }: Pick<Entity, 'id' | 'type' | 'name'>) => ({
      id,
      type,
      name,
    });
    return c.json(
      {
        merge_proposals: pending.value.proposals.map(({ proposal, fromEntity, intoEntity }) => ({
          proposal_id: proposal.id,
          proposed_at: proposal.proposedAt,
          reason_code: proposal.reasonCode,
          from_entity: entityOutput(fromEntity),
          into_entity: entityOutput(intoEntity),
        })),
      },
      200,
    );
  });

  app.post('/n/:namespace/merge-proposals/:proposalId/approve', async (c) => {
    const approved = await approveEntityMergeProposal(forCaller(deps, c.get('caller')), decision(c));
    if (!approved.ok) return answerError(c, approved.error);
    return c.json({ merge_id: approved.value.mergeId }, 200);
  });

  app.post('/n/:namespace/merge-proposals/:proposalId/reject', async (c) => {
    const rejected = await rejectEntityMergeProposal(forCaller(deps, c.get('caller')), decision(c));
    if (!rejected.ok) return answerError(c, rejected.error);
    return c.json({ proposal_id: rejected.value.proposalId, decision: 'rejected' }, 200);
  });

  return app;
}
