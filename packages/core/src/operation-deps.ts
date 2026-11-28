import type { Domain } from './domain.ts';
import type { Embedder } from './embedder.ts';
import type { MemoryStore } from './memory-store.ts';
import type { ReadAccess } from './read-access.ts';
import type { Timestamp } from './timestamp.ts';

/** What a fact operation needs from outside. Passed as its first argument, so tests can pass fakes. */
export type OperationDeps = {
  readonly store: MemoryStore;
  readonly embedder: Embedder;
  readonly domain: Domain;
  readonly now: () => Timestamp;
  readonly newId: () => string;
  /**
   * FL-108, ADR 0030 and 0031: the access labels of the caller the operation runs for, or null
   * when it runs for no caller. The reads that answer a caller pass it to the store.
   */
  readonly access: ReadAccess;
};
