// Tests of the fifteenth migration, the read log (FL-109, ADR 0032): its checks, and the
// triggers that keep every read record as it was written.
import { afterEach, describe, expect, it } from 'vitest';
import { writeTimeline } from './memory-store-contract.ts';
import { openConnection } from './open-connection.ts';
import { closeLater, closeTestStores, openOnFile } from './sqlite-test-store.ts';

afterEach(closeTestStores);

const AT = '2026-06-01T00:00:00.000Z';

describe('the read record migration', () => {
  it('refuses a refused request with a caller or with facts, and a read of another kind with no caller', async () => {
    const { store, path } = openOnFile();
    await writeTimeline(store);
    const db = openConnection(path);
    closeLater(() => db.close());
    const insert = (id: string, callerId: string | null, kind: string, outcome: string, factIds: string) =>
      db
        .prepare(
          `INSERT INTO read_record (id, namespace, caller_id, read_at, kind, outcome, fact_ids)
           VALUES (?, 'repo:example', ?, ?, ?, ?, ?)`,
        )
        .run(id, callerId, AT, kind, outcome, factIds);
    db.exec(
      `INSERT INTO caller (id, namespace, name, access_labels, created_at) VALUES ('c-1', 'repo:example', 'Invented', '[]', '${AT}')`,
    );

    expect(() => insert('r-1', 'c-1', 'refused', 'unauthorized', '[]')).toThrow('CHECK constraint failed');
    expect(() => insert('r-2', null, 'refused', 'unauthorized', '["pg16"]')).toThrow(
      'CHECK constraint failed',
    );
    expect(() => insert('r-3', null, 'recall', 'ok', '[]')).toThrow('CHECK constraint failed');
    expect(() => insert('r-4', 'c-1', 'browse', 'ok', '[]')).toThrow('CHECK constraint failed');
    expect(() => insert('r-5', 'c-unknown', 'recall', 'ok', '[]')).toThrow('FOREIGN KEY constraint failed');
    insert('r-6', null, 'refused', 'unauthorized', '[]');
    insert('r-7', 'c-1', 'recall', 'ok', '["pg16"]');
  });

  it('refuses every update and every delete of a read record', async () => {
    const { store, path } = openOnFile();
    await writeTimeline(store);
    const db = openConnection(path);
    closeLater(() => db.close());
    db.exec(
      `INSERT INTO read_record (id, namespace, caller_id, read_at, kind, outcome, fact_ids)
       VALUES ('r-1', 'repo:example', NULL, '${AT}', 'refused', 'unauthorized', '[]')`,
    );

    expect(() => db.exec("UPDATE read_record SET outcome = 'ok' WHERE id = 'r-1'")).toThrow(
      'read records are never updated',
    );
    expect(() => db.exec("DELETE FROM read_record WHERE id = 'r-1'")).toThrow(
      'read records are never deleted',
    );
  });
});
