import type { Domain } from './domain.ts';
import type { Embedder } from './embedder.ts';
import type { MemoryStore } from './memory-store.ts';
import type { Caller } from './caller.ts';
import type { Timestamp } from './timestamp.ts';

/** What a fact operation needs from outside. Passed as its first argument, so tests can pass fakes. */
export type OperationDeps = {
  readonly store: MemoryStore;
  readonly embedder: Embedder;
  readonly domain: Domain;
  readonly now: () => Timestamp;
  readonly newId: () => string;
  /**
   * ADR 0030: the caller the operation runs for, or null when it runs for no caller: the MCP
   * server over stdio, maintenance, a command a person runs. The reads that answer a caller
   * filter by its access labels (ADR 0031, FL-108) and record what it read (ADR 0032, FL-109).
   */
  readonly caller: Caller | null;
};
