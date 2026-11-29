// Tests of the nineteenth migration, the caller of a change set (FL-120, ADR 0038): the triggers
// that keep every row as the commit wrote it.
import { afterEach, describe, expect, it } from 'vitest';
import { at, changeSet, writeTimeline } from './memory-store-contract.ts';
import { openConnection } from './open-connection.ts';
import { closeLater, closeTestStores, openOnFile } from './sqlite-test-store.ts';

afterEach(closeTestStores);

describe('the change set caller migration', () => {
  it('refuses every update and every delete of the caller of a change set', async () => {
    const { store, path } = openOnFile();
    await writeTimeline(store);
    const created = await store.createCaller({
      caller: {
        id: 'c-1',
        namespace: 'repo:example',
        name: 'Invented clinician c-1',
        accessLabels: [],
        createdAt: at('2026-06-01'),
        revokedAt: null,
      },
      token: {
        id: 't-1',
        callerId: 'c-1',
        namespace: 'repo:example',
        digest: 'a'.repeat(64),
        createdAt: at('2026-06-01'),
        revokedAt: null,
      },
    });
    const committed = await store.commit(
      changeSet('op-1', '2026-06-02', [{ kind: 'attach_source', factId: 'pg16', sourceId: 's-1' }], {
        reasonCode: 'restated',
        callerId: 'c-1',
      }),
    );
    const db = openConnection(path);
    closeLater(() => db.close());

    expect([created.ok, committed.ok]).toEqual([true, true]);
    expect(() =>
      db.exec("UPDATE change_set_caller SET caller_id = 'c-2' WHERE operation_id = 'op-1'"),
    ).toThrow('the caller of a change set is never changed');
    expect(() => db.exec("DELETE FROM change_set_caller WHERE operation_id = 'op-1'")).toThrow(
      'the caller of a change set is never deleted',
    );
  });
});
