import type { Entity, EntityId, Namespace } from '../fact.ts';
import type { MemoryStore } from '../memory-store.ts';
import { ok, type Result } from '../result.ts';

const PAGE_SIZE = 500;

/** Every entity of a namespace that is not purged, merged ones included, read page by page. */
export async function readAllEntities(
  store: MemoryStore,
  namespace: Namespace,
): Promise<Result<readonly Entity[]>> {
  const entities: Entity[] = [];
  let after: EntityId | null = null;
  for (;;) {
    const page = await store.listEntities({ namespace, afterEntityId: after, limit: PAGE_SIZE });
    if (!page.ok) return page;
    entities.push(...page.value);
    const last = page.value.at(-1);
    if (last === undefined || page.value.length < PAGE_SIZE) return ok(entities);
    after = last.id;
  }
}
