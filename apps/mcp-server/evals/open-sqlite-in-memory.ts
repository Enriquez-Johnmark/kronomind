// The store a scenario or a measurement runs on unless it is given another (FL-130).
import type { MemoryStore } from '@kronomind/core';
import { openSqliteMemoryStore } from '@kronomind/storage';

/** The embedding model a new store is opened for: its name and the size of its vectors. */
export type StoreModel = { readonly embeddingModel: string; readonly embeddingDimensions: number };

/** Opens a new, empty store for one run, for the given model. */
export type OpenStore = (model: StoreModel) => Promise<MemoryStore>;

/** A new SQLite database in memory. */
export const openSqliteInMemory: OpenStore = async (model) => {
  const opened = openSqliteMemoryStore({ path: ':memory:', ...model });
  if (!opened.ok) throw new Error(opened.error.message);
  return opened.value;
};
