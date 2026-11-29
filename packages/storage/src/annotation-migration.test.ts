// Tests of the seventeenth migration, annotations (FL-115, ADR 0036): its check, and the
// triggers that keep every annotation as it was written.
import { afterEach, describe, expect, it } from 'vitest';
import { writeTimeline } from './memory-store-contract.ts';
import { openConnection } from './open-connection.ts';
import { closeLater, closeTestStores, openOnFile } from './sqlite-test-store.ts';

afterEach(closeTestStores);

const INSERT = `INSERT INTO annotation (id, namespace, fact_id, kind, source_id, created_at)
                VALUES (?, 'repo:example', 'pg16', ?, 's-2', '2026-06-01T00:00:00.000Z')`;

describe('the annotation migration', () => {
  it('accepts the four kinds of annotation and refuses any other', async () => {
    const { store, path } = openOnFile();
    await writeTimeline(store);
    const db = openConnection(path);
    closeLater(() => db.close());
    const insert = (id: string, kind: string) => db.prepare(INSERT).run(id, kind);

    for (const [index, kind] of [
      'amendment_request',
      'amendment_denial',
      'statement_of_disagreement',
      'rebuttal',
    ].entries()) {
      insert(`a-${index}`, kind);
    }
    expect(() => insert('a-x', 'comment')).toThrow('CHECK constraint failed');
  });

  it('refuses every update and every delete of an annotation', async () => {
    const { store, path } = openOnFile();
    await writeTimeline(store);
    const db = openConnection(path);
    closeLater(() => db.close());
    db.prepare(INSERT).run('a-1', 'amendment_request');

    expect(() => db.exec("UPDATE annotation SET kind = 'rebuttal' WHERE id = 'a-1'")).toThrow(
      'annotations are never updated',
    );
    expect(() => db.exec("DELETE FROM annotation WHERE id = 'a-1'")).toThrow('annotations are never deleted');
  });
});
