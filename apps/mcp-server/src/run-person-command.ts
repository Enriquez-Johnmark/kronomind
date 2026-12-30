import type { Command } from './read-command.ts';
import { type CallersCommandDeps, runCallersCommand } from './run-callers-command.ts';
import { type ImportCommandDeps, runImportCommand } from './run-import-command.ts';
import { type ProposalsCommandDeps, runProposalsCommand } from './run-proposals-command.ts';
import { type PurgeCommandDeps, runPurgeCommand } from './run-purge-command.ts';
import { runPurgeEntityCommand } from './run-purge-entity-command.ts';
import { type AnnotationsCommandDeps, runAnnotationsCommand } from './run-annotations-command.ts';
import { type ReadsCommandDeps, runReadsCommand } from './run-reads-command.ts';

/** A command a person runs, which is not an MCP server: purge (FL-072, FL-155), proposals (FL-070), the FHIR import (FL-092), callers (FL-106), reads (FL-109) or annotations (FL-116). */
export type PersonCommand = Exclude<
  Command,
  | { readonly kind: 'serve' }
  | { readonly kind: 'maintenance' }
  | { readonly kind: 'recall_hook' }
  | { readonly kind: 'demo_healthcare' }
>;

/** Runs a command a person runs and returns its exit code. The one place a command argument is routed. */
export function runPersonCommand(
  deps: PurgeCommandDeps &
    ProposalsCommandDeps &
    ImportCommandDeps &
    CallersCommandDeps &
    ReadsCommandDeps &
    AnnotationsCommandDeps,
  command: PersonCommand,
): Promise<number> {
  switch (command.kind) {
    case 'list_proposals':
    case 'approve_proposal':
    case 'reject_proposal':
      return runProposalsCommand(deps, command);
    case 'add_caller':
    case 'add_caller_token':
    case 'revoke_caller':
    case 'revoke_caller_token':
    case 'list_callers':
      return runCallersCommand(deps, command);
    case 'import_fhir':
      return runImportCommand(deps, command);
    case 'list_reads':
      return runReadsCommand(deps, command);
    case 'add_annotation':
    case 'list_annotations':
      return runAnnotationsCommand(deps, command);
    case 'purge_entity':
      return runPurgeEntityCommand(deps, command);
    case 'list_sources':
    case 'purge':
    case 'invalid':
      return runPurgeCommand(deps, command);
    default: {
      const unhandled: never = command;
      throw new Error(`Unhandled command: ${JSON.stringify(unhandled)}`);
    }
  }
}
