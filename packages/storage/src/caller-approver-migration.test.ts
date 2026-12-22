// Tests of the twentieth migration, the approver mark of a caller (FL-135, ADR 0042): it is false
// for a caller written before it, and changes only as the rest of a caller does, never.
import { afterEach, describe, expect, it } from 'vitest';
import { at } from './memory-store-contract.ts';
import { openConnection } from './open-connection.ts';
import { closeLater, closeTestStores, openOnFile } from './sqlite-test-store.ts';

afterEach(closeTestStores);

/** A store on a file with the invented caller c-1, not an approver, and a second connection. */
async function openWithOneCaller() {
  const { store, path } = openOnFile();
  const created = await store.createCaller({
    caller: {
      id: 'c-1',
      namespace: 'repo:example',
      name: 'Invented clinician c-1',
      accessLabels: [],
      canApprove: false,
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
  if (!created.ok) throw new Error('The invented caller was not written.');
  const db = openConnection(path);
  closeLater(() => db.close());
  return db;
}

describe('the caller approver migration', () => {
  it('refuses to make a caller an approver after it was created', async () => {
    const db = await openWithOneCaller();

    const update = () => db.exec("UPDATE caller SET can_approve = 1 WHERE id = 'c-1'");

    expect(update).toThrow('a caller changes only by being revoked once');
  });

  it('refuses to change the mark while revoking the caller', async () => {
    const db = await openWithOneCaller();

    const update = () =>
      db.exec("UPDATE caller SET can_approve = 1, revoked_at = '2026-06-02T00:00:00.000Z' WHERE id = 'c-1'");

    expect(update).toThrow('a caller changes only by being revoked once');
  });

  it('still lets a caller be revoked once', async () => {
    const db = await openWithOneCaller();

    db.exec("UPDATE caller SET revoked_at = '2026-06-02T00:00:00.000Z' WHERE id = 'c-1'");

    expect(db.prepare("SELECT can_approve FROM caller WHERE id = 'c-1'").get()).toEqual({ can_approve: 0 });
  });

  it('refuses a mark other than 0 or 1', async () => {
    const db = await openWithOneCaller();

    const insert = () =>
      db.exec(
        "INSERT INTO caller (id, namespace, name, access_labels, can_approve, created_at) VALUES ('c-2', 'repo:example', 'Other', '[]', 2, '2026-06-01T00:00:00.000Z')",
      );

    expect(insert).toThrow('CHECK constraint failed');
  });
});
