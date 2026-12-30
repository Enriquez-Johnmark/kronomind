import type { Caller } from './caller.ts';
import { digestToken } from './digest-token.ts';
import type { AccessLabel, Namespace } from './fact.ts';
import type { MemoryStore } from './memory-store.ts';
import { parseDateInput } from './timestamp.ts';

/**
 * Stores an invented caller of a namespace with these access labels, for a test, and returns
 * it. Its identifier names its labels and whether it is an approver, so asking again for the same
 * returns the same caller. A caller must be stored before its reads can be recorded (FL-109).
 */
export async function createTestCaller(
  store: MemoryStore,
  options: {
    readonly namespace: Namespace;
    readonly accessLabels: readonly AccessLabel[];
    readonly canApprove?: boolean;
  },
): Promise<Caller> {
  const createdAt = parseDateInput('2026-01-01');
  if (!createdAt.ok) throw new Error(createdAt.error.message);
  const canApprove = options.canApprove ?? false;
  const id = `c-test-${options.accessLabels.join('+') || 'open'}${canApprove ? '-approver' : ''}`;
  const caller: Caller = {
    id,
    namespace: options.namespace,
    name: 'Invented caller',
    accessLabels: options.accessLabels,
    canApprove,
    createdAt: createdAt.value,
    revokedAt: null,
  };
  const created = await store.createCaller({
    caller,
    token: {
      id: `t-${id}`,
      callerId: id,
      namespace: options.namespace,
      digest: await digestToken(id),
      createdAt: createdAt.value,
      revokedAt: null,
    },
  });
  if (!created.ok && created.error.code !== 'already_exists') throw new Error(created.error.message);
  return caller;
}
