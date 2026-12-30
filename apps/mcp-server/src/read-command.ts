import { ANNOTATION_KINDS, parseDateInput, type Timestamp } from '@kronomind/core';
import type { AnnotationsCommand } from './run-annotations-command.ts';
import type { CallersCommand } from './run-callers-command.ts';
import type { ReadsCommand } from './run-reads-command.ts';

type PurgeReason = 'erasure_requested' | 'secret_stored';

/** What the entry point is asked to do, from its arguments. */
export type Command =
  | { readonly kind: 'serve' }
  | { readonly kind: 'maintenance' }
  | { readonly kind: 'recall_hook' }
  | { readonly kind: 'list_sources'; readonly factId: string }
  | {
      readonly kind: 'purge';
      readonly sourceId: string;
      readonly reason: PurgeReason;
    }
  | {
      readonly kind: 'purge_entity';
      readonly entityType: string;
      readonly name: string;
      readonly reason: PurgeReason;
      readonly alsoNamed: readonly string[];
      /** Without it, the command only shows what it would do. */
      readonly isConfirmed: boolean;
    }
  | { readonly kind: 'list_proposals' }
  | { readonly kind: 'approve_proposal'; readonly proposalId: string }
  | { readonly kind: 'reject_proposal'; readonly proposalId: string }
  | { readonly kind: 'import_fhir'; readonly path: string; readonly labelSystem: string | null }
  | { readonly kind: 'demo_healthcare' }
  | CallersCommand
  | ReadsCommand
  | AnnotationsCommand
  | { readonly kind: 'invalid'; readonly message: string };

const USAGE =
  'Usage: kronomind maintenance | kronomind hook recall | kronomind purge sources <fact-id> | kronomind purge source <source-id> --reason erasure_requested|secret_stored | kronomind purge entity <type> <name> --reason erasure_requested|secret_stored [--also-named <name>]... [--confirm] | kronomind proposals list | kronomind proposals approve|reject <proposal-id> | kronomind import fhir <file> [--label-system <uri>] | kronomind demo healthcare | kronomind callers add <name> [--approver] [--label <label>]... | kronomind callers token|revoke <caller-id> | kronomind callers revoke-token <token-id> | kronomind callers list | kronomind annotations add <fact-id> --kind amendment_request|amendment_denial|statement_of_disagreement|rebuttal --file <file> | kronomind annotations list <fact-id> | kronomind reads list [--caller <caller-id>] [--fact <fact-id>] [--since <date>] [--until <date>] [--limit <n>]';

/**
 * Reads the command from the arguments after the script. No argument serves MCP over stdio;
 * `maintenance` runs the maintenance jobs once (FL-048); `purge` lists the sources behind a
 * fact, purges one source (ADR 0012, FL-072), or shows and then purges everything about one entity
 * (ADR 0049, FL-155). `hook recall` is the prompt hook a host runs,
 * with the prompt on standard input (FL-080). Purge is a command a person runs, never an
 * MCP tool. `proposals` lists pending proposals, or approves or rejects one (FL-070): a person
 * decides them, so it is never an MCP tool either. `import fhir` imports FHIR R4 resources from a
 * file under the healthcare domain (FL-092). `demo healthcare` runs the demo on invented records
 * in a database of its own (FL-094). `callers` creates, lists and revokes the callers of the HTTP
 * API and their tokens (FL-106); a person runs it, so it is never an MCP tool. `reads list` lists
 * the read log of the API (FL-109), which only a person reads.
 */
export function readCommand(args: readonly string[]): Command {
  if (args.length === 0) return { kind: 'serve' };
  const [command, form, id, flag, reason] = args;
  if (command === 'maintenance' && args.length === 1) return { kind: 'maintenance' };
  if (command === 'hook' && form === 'recall' && args.length === 2) return { kind: 'recall_hook' };
  if (command === 'proposals') return readProposalsCommand(form, id, args.length);
  if (command === 'callers') return readCallersCommand(args.slice(1));
  if (command === 'reads') return readReadsCommand(args.slice(1));
  if (command === 'annotations') return readAnnotationsCommand(args.slice(1));
  if (command === 'demo') {
    return form === 'healthcare' && args.length === 2
      ? { kind: 'demo_healthcare' }
      : { kind: 'invalid', message: USAGE };
  }
  if (command === 'import') {
    if (form !== 'fhir' || id === undefined) return { kind: 'invalid', message: USAGE };
    if (args.length === 3) return { kind: 'import_fhir', path: id, labelSystem: null };
    // FL-110: the code system of meta.security whose codes become the sources' access labels.
    return flag === '--label-system' && reason !== undefined && reason !== '' && args.length === 5
      ? { kind: 'import_fhir', path: id, labelSystem: reason }
      : { kind: 'invalid', message: USAGE };
  }
  if (command !== 'purge') return { kind: 'invalid', message: `Unknown command "${command}". ${USAGE}` };
  if (form === 'sources' && id !== undefined && args.length === 3)
    return { kind: 'list_sources', factId: id };
  if (form === 'source' && id !== undefined) {
    if (flag !== '--reason' || reason === undefined || args.length !== 5) return NO_REASON;
    return isPurgeReason(reason) ? { kind: 'purge', sourceId: id, reason } : unknownReason(reason);
  }
  if (form === 'entity') return readPurgeEntityCommand(args.slice(2));
  return { kind: 'invalid', message: USAGE };
}

const NO_REASON: Command = {
  kind: 'invalid',
  message: `A purge needs a reason: --reason erasure_requested or --reason secret_stored. ${USAGE}`,
};

function isPurgeReason(reason: string): reason is PurgeReason {
  return reason === 'erasure_requested' || reason === 'secret_stored';
}

function unknownReason(reason: string): Command {
  return {
    kind: 'invalid',
    message: `The reason "${reason}" is not one of erasure_requested, secret_stored.`,
  };
}

/** `purge entity`: a type and a name, then a reason once, any number of other names, and `--confirm`. */
function readPurgeEntityCommand(args: readonly string[]): Command {
  const [entityType, name, ...flags] = args;
  if (!entityType || !name?.trim()) return { kind: 'invalid', message: USAGE };
  const alsoNamed: string[] = [];
  let reason: string | null = null;
  let isConfirmed = false;
  for (let index = 0; index < flags.length; index += 1) {
    const flag = flags[index];
    if (flag === '--confirm' && !isConfirmed) {
      isConfirmed = true;
      continue;
    }
    index += 1;
    const value = flags[index];
    if (!value?.trim()) return { kind: 'invalid', message: USAGE };
    if (flag === '--reason' && reason === null) reason = value;
    else if (flag === '--also-named') alsoNamed.push(value);
    else return { kind: 'invalid', message: USAGE };
  }
  if (reason === null) return NO_REASON;
  if (!isPurgeReason(reason)) return unknownReason(reason);
  return { kind: 'purge_entity', entityType, name, reason, alsoNamed, isConfirmed };
}

/**
 * The five forms of the callers command (FL-106). A caller is created with any number of
 * `--label` flags and, once, `--approver` (ADR 0042).
 */
function readCallersCommand(args: readonly string[]): Command {
  const [form, value, ...rest] = args;
  if (form === 'list' && args.length === 1) return { kind: 'list_callers' };
  if (value === undefined) return { kind: 'invalid', message: USAGE };
  if (form === 'add') {
    const accessLabels: string[] = [];
    let canApprove = false;
    let index = 0;
    while (index < rest.length) {
      const flag = rest[index];
      if (flag === '--approver' && !canApprove) {
        canApprove = true;
        index += 1;
        continue;
      }
      const label = rest[index + 1];
      if (flag !== '--label' || label === undefined || label === '')
        return { kind: 'invalid', message: USAGE };
      accessLabels.push(label);
      index += 2;
    }
    return { kind: 'add_caller', name: value, accessLabels, canApprove };
  }
  if (rest.length > 0) return { kind: 'invalid', message: USAGE };
  if (form === 'token') return { kind: 'add_caller_token', callerId: value };
  if (form === 'revoke') return { kind: 'revoke_caller', callerId: value };
  if (form === 'revoke-token') return { kind: 'revoke_caller_token', tokenId: value };
  return { kind: 'invalid', message: USAGE };
}

/** The two forms of the annotations command (FL-116): `add` takes a kind and the file of its text. */
function readAnnotationsCommand(args: readonly string[]): Command {
  const [form, factId, kindFlag, kind, fileFlag, path] = args;
  if (factId === undefined || factId === '') return { kind: 'invalid', message: USAGE };
  if (form === 'list' && args.length === 2) return { kind: 'list_annotations', factId };
  if (
    form !== 'add' ||
    args.length !== 6 ||
    kindFlag !== '--kind' ||
    fileFlag !== '--file' ||
    path === undefined
  )
    return { kind: 'invalid', message: USAGE };
  const annotationKind = ANNOTATION_KINDS.find((known) => known === kind);
  if (annotationKind === undefined)
    return { kind: 'invalid', message: `The kind "${kind}" is not one of ${ANNOTATION_KINDS.join(', ')}.` };
  return { kind: 'add_annotation', factId, annotationKind, path };
}

/** The reads command (FL-109): `list`, then any of five flags, each with a value. A period is half-open. */
function readReadsCommand(args: readonly string[]): Command {
  const [form, ...flags] = args;
  if (form !== 'list') return { kind: 'invalid', message: USAGE };
  let callerId: string | null = null;
  let factId: string | null = null;
  let readFrom: Timestamp | null = null;
  let readUntil: Timestamp | null = null;
  let limit = 100;
  for (let index = 0; index < flags.length; index += 2) {
    const flag = flags[index];
    const value = flags[index + 1];
    if (value === undefined || value === '') return { kind: 'invalid', message: USAGE };
    if (flag === '--caller') callerId = value;
    else if (flag === '--fact') factId = value;
    else if (flag === '--since' || flag === '--until') {
      const date = parseDateInput(value);
      if (!date.ok) return { kind: 'invalid', message: `The date "${value}" is not a date. ${USAGE}` };
      if (flag === '--since') readFrom = date.value;
      else readUntil = date.value;
    } else if (flag === '--limit') {
      limit = Number(value);
      if (!Number.isInteger(limit) || limit < 1)
        return { kind: 'invalid', message: `The limit must be a whole number of at least 1. ${USAGE}` };
    } else return { kind: 'invalid', message: USAGE };
  }
  return { kind: 'list_reads', callerId, factId, readFrom, readUntil, limit };
}

/** The three forms of the proposals command. */
function readProposalsCommand(form: string | undefined, id: string | undefined, count: number): Command {
  if (form === 'list' && count === 2) return { kind: 'list_proposals' };
  if ((form === 'approve' || form === 'reject') && id !== undefined && count === 3) {
    return form === 'approve'
      ? { kind: 'approve_proposal', proposalId: id }
      : { kind: 'reject_proposal', proposalId: id };
  }
  return { kind: 'invalid', message: USAGE };
}
