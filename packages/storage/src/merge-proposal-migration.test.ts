// Tests of the eighteenth migration, merge proposals (FL-117, ADR 0037): its checks, and the
// triggers that let a proposal change only by being decided once.
import { afterEach, describe, expect, it } from 'vitest';
import { writeTimeline } from './memory-store-contract.ts';
import { openConnection } from './open-connection.ts';
import { closeLater, closeTestStores, openOnFile } from './sqlite-test-store.ts';

afterEach(closeTestStores);

const AT = '2026-06-01T00:00:00.000Z';
const LATER = '2026-06-02T00:00:00.000Z';

async function openWithTwoEntities() {
  const { store, path } = openOnFile();
  await writeTimeline(store);
  const db = openConnection(path);
  closeLater(() => db.close());
  db.exec(`INSERT INTO entity (id, namespace, type, name, name_key, created_at)
           VALUES ('e-two', 'repo:example', 'repository', 'example two', 'example two', '${AT}')`);
  const insert = (id: string, from: string, into: string) =>
    db
      .prepare(
        `INSERT INTO proposed_entity_merge (id, namespace, from_entity_id, into_entity_id, reason_code, proposed_at, state)
         VALUES (?, 'repo:example', ?, ?, 'same_entity', '${AT}', 'pending')`,
      )
      .run(id, from, into);
  return { db, insert };
}

describe('the merge proposal migration', () => {
  it('refuses a proposal to merge an entity with itself', async () => {
    const { insert } = await openWithTwoEntities();

    expect(() => insert('mp-1', 'e-repo', 'e-repo')).toThrow('CHECK constraint failed');
    insert('mp-2', 'e-two', 'e-repo');
  });

  it('lets a proposal be decided once, and refuses any other update and every delete', async () => {
    const { db, insert } = await openWithTwoEntities();
    insert('mp-1', 'e-two', 'e-repo');

    expect(() =>
      db.exec("UPDATE proposed_entity_merge SET into_entity_id = 'e-two' WHERE id = 'mp-1'"),
    ).toThrow('a merge proposal changes only by being decided once');
    expect(() =>
      db.exec(
        `UPDATE proposed_entity_merge SET state = 'approved', decided_at = '${LATER}', from_entity_id = 'e-repo' WHERE id = 'mp-1'`,
      ),
    ).toThrow('a merge proposal changes only by being decided once');
    db.exec(`UPDATE proposed_entity_merge SET state = 'rejected', decided_at = '${LATER}' WHERE id = 'mp-1'`);
    expect(() => db.exec(`UPDATE proposed_entity_merge SET state = 'approved' WHERE id = 'mp-1'`)).toThrow(
      'a merge proposal changes only by being decided once',
    );
    expect(() => db.exec("DELETE FROM proposed_entity_merge WHERE id = 'mp-1'")).toThrow(
      'merge proposals are never deleted',
    );
  });
});
