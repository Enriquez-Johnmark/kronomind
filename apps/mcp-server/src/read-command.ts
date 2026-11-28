import type { CallersCommand } from './run-callers-command.ts';

/** What the entry point is asked to do, from its arguments. */
export type Command =
  | { readonly kind: 'serve' }
  | { readonly kind: 'maintenance' }
  | { readonly kind: 'recall_hook' }
  | { readonly kind: 'list_sources'; readonly factId: string }
  | {
      readonly kind: 'purge';
      readonly sourceId: string;
      readonly reason: 'erasure_requested' | 'secret_stored';
    }
  | { readonly kind: 'list_proposals' }
  | { readonly kind: 'approve_proposal'; readonly proposalId: string }
  | { readonly kind: 'reject_proposal'; readonly proposalId: string }
  | { readonly kind: 'import_fhir'; readonly path: string }
  | { readonly kind: 'demo_healthcare' }
  | CallersCommand
  | { readonly kind: 'invalid'; readonly message: string };

const USAGE =
  'Usage: kronomind maintenance | kronomind hook recall | kronomind purge sources <fact-id> | kronomind purge source <source-id> --reason erasure_requested|secret_stored | kronomind proposals list | kronomind proposals approve|reject <proposal-id> | kronomind import fhir <file> | kronomind demo healthcare | kronomind callers add <name> [--label <label>]... | kronomind callers token|revoke <caller-id> | kronomind callers revoke-token <token-id> | kronomind callers list';

/**
 * Reads the command from the arguments after the script. No argument serves MCP over stdio;
 * `maintenance` runs the maintenance jobs once (FL-048); `purge` lists the sources behind a
 * fact or purges one source (ADR 0012, FL-072). `hook recall` is the prompt hook a host runs,
 * with the prompt on standard input (FL-080). Purge is a command a person runs, never an
 * MCP tool. `proposals` lists pending proposals, or approves or rejects one (FL-070): a person
 * decides them, so it is never an MCP tool either. `import fhir` imports FHIR R4 resources from a
 * file under the healthcare domain (FL-092). `demo healthcare` runs the demo on invented records
 * in a database of its own (FL-094). `callers` creates, lists and revokes the callers of the HTTP
 * API and their tokens (FL-106); a person runs it, so it is never an MCP tool.
 */
export function readCommand(args: readonly string[]): Command {
  if (args.length === 0) return { kind: 'serve' };
  const [command, form, id, flag, reason] = args;
  if (command === 'maintenance' && args.length === 1) return { kind: 'maintenance' };
  if (command === 'hook' && form === 'recall' && args.length === 2) return { kind: 'recall_hook' };
  if (command === 'proposals') return readProposalsCommand(form, id, args.length);
  if (command === 'callers') return readCallersCommand(args.slice(1));
  if (command === 'demo') {
    return form === 'healthcare' && args.length === 2
      ? { kind: 'demo_healthcare' }
      : { kind: 'invalid', message: USAGE };
  }
  if (command === 'import') {
    return form === 'fhir' && id !== undefined && args.length === 3
      ? { kind: 'import_fhir', path: id }
      : { kind: 'invalid', message: USAGE };
  }
  if (command !== 'purge') return { kind: 'invalid', message: `Unknown command "${command}". ${USAGE}` };
  if (form === 'sources' && id !== undefined && args.length === 3)
    return { kind: 'list_sources', factId: id };
  if (form === 'source' && id !== undefined) {
    if (flag !== '--reason' || reason === undefined || args.length !== 5) {
      return {
        kind: 'invalid',
        message: `A purge needs a reason: --reason erasure_requested or --reason secret_stored. ${USAGE}`,
      };
    }
    if (reason !== 'erasure_requested' && reason !== 'secret_stored') {
      return {
        kind: 'invalid',
        message: `The reason "${reason}" is not one of erasure_requested, secret_stored.`,
      };
    }
    return { kind: 'purge', sourceId: id, reason };
  }
  return { kind: 'invalid', message: USAGE };
}

/** The five forms of the callers command (FL-106). A caller is created with any number of `--label` flags. */
function readCallersCommand(args: readonly string[]): Command {
  const [form, value, ...rest] = args;
  if (form === 'list' && args.length === 1) return { kind: 'list_callers' };
  if (value === undefined) return { kind: 'invalid', message: USAGE };
  if (form === 'add') {
    const accessLabels: string[] = [];
    for (let index = 0; index < rest.length; index += 2) {
      const flag = rest[index];
      const label = rest[index + 1];
      if (flag !== '--label' || label === undefined || label === '')
        return { kind: 'invalid', message: USAGE };
      accessLabels.push(label);
    }
    return { kind: 'add_caller', name: value, accessLabels };
  }
  if (rest.length > 0) return { kind: 'invalid', message: USAGE };
  if (form === 'token') return { kind: 'add_caller_token', callerId: value };
  if (form === 'revoke') return { kind: 'revoke_caller', callerId: value };
  if (form === 'revoke-token') return { kind: 'revoke_caller_token', tokenId: value };
  return { kind: 'invalid', message: USAGE };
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
