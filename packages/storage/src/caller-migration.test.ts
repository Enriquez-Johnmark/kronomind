// Tests of the thirteenth migration, which adds callers and their tokens (FL-106, ADR 0030):
// the rules the database enforces, which the contract suite cannot see.
import { afterEach, describe, expect, it } from 'vitest';
import { openConnection } from './open-connection.ts';
import { closeLater, closeTestStores, openOnFile } from './sqlite-test-store.ts';

afterEach(closeTestStores);

const CREATED = '2026-06-01T00:00:00.000Z';

function openWithOneCaller() {
  const { path } = openOnFile();
  const db = openConnection(path);
  closeLater(() => db.close());
  db.prepare(
    `INSERT INTO caller (id, namespace, name, access_labels, created_at) VALUES ('c-1', 'repo:example', 'Invented clinician', '["ward:a"]', ?)`,
  ).run(CREATED);
  db.prepare(
    `INSERT INTO caller_token (id, caller_id, namespace, digest, created_at) VALUES ('t-1', 'c-1', 'repo:example', ?, ?)`,
  ).run('a'.repeat(64), CREATED);
  return db;
}

describe('the caller migration', () => {
  it('refuses to delete a caller or a token, and every update but one revocation', () => {
    const db = openWithOneCaller();

    expect(() => db.exec('DELETE FROM caller')).toThrow('callers are never deleted');
    expect(() => db.exec('DELETE FROM caller_token')).toThrow('caller tokens are never deleted');
    expect(() => db.exec("UPDATE caller SET name = 'Someone else'")).toThrow(
      'changes only by being revoked once',
    );
    expect(() => db.exec(`UPDATE caller_token SET digest = '${'b'.repeat(64)}'`)).toThrow(
      'changes only by being revoked once',
    );
    // A revocation may change nothing else: the clause that names each column is what refuses these.
    expect(() =>
      db.exec("UPDATE caller SET revoked_at = '2026-06-02T00:00:00.000Z', name = 'Someone else'"),
    ).toThrow('changes only by being revoked once');
    expect(() =>
      db.exec("UPDATE caller SET revoked_at = '2026-06-02T00:00:00.000Z', access_labels = '[\"ward:b\"]'"),
    ).toThrow('changes only by being revoked once');
    expect(() =>
      db.exec(
        `UPDATE caller_token SET revoked_at = '2026-06-02T00:00:00.000Z', digest = '${'b'.repeat(64)}'`,
      ),
    ).toThrow('changes only by being revoked once');
    db.exec("UPDATE caller SET revoked_at = '2026-06-02T00:00:00.000Z'");
    db.exec("UPDATE caller_token SET revoked_at = '2026-06-02T00:00:00.000Z'");
    expect(() => db.exec('UPDATE caller SET revoked_at = NULL')).toThrow(
      'changes only by being revoked once',
    );
    expect(() => db.exec("UPDATE caller_token SET revoked_at = '2026-06-03T00:00:00.000Z'")).toThrow(
      'changes only by being revoked once',
    );
  });

  it('refuses a digest that is taken or not 64 lower-case hex characters', () => {
    const db = openWithOneCaller();
    const insert = (id: string, digest: string) =>
      db
        .prepare(
          `INSERT INTO caller_token (id, caller_id, namespace, digest, created_at) VALUES (?, 'c-1', 'repo:example', ?, ?)`,
        )
        .run(id, digest, CREATED);

    expect(() => insert('t-2', 'a'.repeat(64))).toThrow('UNIQUE constraint failed');
    expect(() => insert('t-3', 'A'.repeat(64))).toThrow('CHECK constraint failed');
    expect(() => insert('t-4', 'a'.repeat(63))).toThrow('CHECK constraint failed');
  });
});
