import type { FactId, MemoryStore, Namespace, Timestamp } from '@kronomind/core';

export type ReadsCommandDeps = {
  readonly store: MemoryStore;
  readonly namespace: Namespace;
  /** Writes one line for the person running the command. */
  readonly write: (line: string) => void;
};

/** The reads command of FL-109: the read records of the configured namespace, by any filters given. */
export type ReadsCommand = {
  readonly kind: 'list_reads';
  readonly callerId: string | null;
  readonly factId: FactId | null;
  readonly readFrom: Timestamp | null;
  readonly readUntil: Timestamp | null;
  readonly limit: number;
};

/**
 * Lists the read log (ADR 0032), newest first, one tab-separated line per read: when, the caller
 * or `-` for a refused request, the kind of read, how it ended, and the facts it returned or `-`.
 * A person runs it, so it is never an MCP tool. Returns the exit code.
 */
export async function runReadsCommand(deps: ReadsCommandDeps, command: ReadsCommand): Promise<number> {
  const listed = await deps.store.listReadRecords({
    namespace: deps.namespace,
    callerId: command.callerId,
    factId: command.factId,
    readFrom: command.readFrom,
    readUntil: command.readUntil,
    limit: command.limit,
  });
  if (!listed.ok) {
    deps.write(`${listed.error.code}: ${listed.error.message}`);
    return 1;
  }
  if (listed.value.length === 0) {
    deps.write(`No read records in ${deps.namespace} match.`);
    return 0;
  }
  for (const record of listed.value) {
    const facts = record.factIds.length === 0 ? '-' : record.factIds.join(',');
    deps.write([record.readAt, record.callerId ?? '-', record.kind, record.outcome, facts].join('\t'));
  }
  return 0;
}
