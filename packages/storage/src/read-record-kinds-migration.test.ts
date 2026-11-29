// Tests of the sixteenth migration, which adds the read kind record_fact (FL-114, Q-89): its
// checks, its triggers, and its application to a database that holds read records already.
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { toTimestamp } from '@kronomind/core';
import { afterEach, describe, expect, it } from 'vitest';
import { writeTimeline } from './memory-store-contract.ts';
import { openConnection } from './open-connection.ts';
import { openSqliteMemoryStore } from './open-sqlite-memory-store.ts';
import { runMigrations } from './run-migrations.ts';
import { closeLater, closeTestStores, FIXTURE_MODEL, openOnFile } from './sqlite-test-store.ts';

const MIGRATIONS = join(import.meta.dirname, '..', 'migrations');
const THIS = '0016_read_record_of_recording.sql';
const AT = '2026-06-01T00:00:00.000Z';
const CALLER = `INSERT INTO caller (id, namespace, name, access_labels, created_at)
                VALUES ('c-1', 'repo:example', 'Invented', '[]', '${AT}')`;

afterEach(closeTestStores);

describe('the read record kinds migration', () => {
  it('accepts a read of kind record_fact, still refuses a kind it does not know, and keeps its triggers', async () => {
    const { store, path } = openOnFile();
    await writeTimeline(store);
    const db = openConnection(path);
    closeLater(() => db.close());
    db.exec(CALLER);
    const insert = (id: string, kind: string) =>
      db
        .prepare(
          `INSERT INTO read_record (id, namespace, caller_id, read_at, kind, outcome, fact_ids)
           VALUES (?, 'repo:example', 'c-1', ?, ?, 'ok', '["pg16"]')`,
        )
        .run(id, AT, kind);

    insert('r-1', 'record_fact');
    expect(() => insert('r-2', 'browse')).toThrow('CHECK constraint failed');
    expect(() => db.exec("UPDATE read_record SET outcome = 'not_found' WHERE id = 'r-1'")).toThrow(
      'read records are never updated',
    );
    expect(() => db.exec("DELETE FROM read_record WHERE id = 'r-1'")).toThrow(
      'read records are never deleted',
    );
  });

  it('keeps every read record made before it, and reads them the same afterwards', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'kronomind-upgrade-'));
    closeLater(() => rmSync(directory, { recursive: true }));
    const earlierOnly = join(directory, 'migrations');
    mkdirSync(earlierOnly);
    for (const fileName of readdirSync(MIGRATIONS).filter((name) => name.endsWith('.sql') && name < THIS)) {
      copyFileSync(join(MIGRATIONS, fileName), join(earlierOnly, fileName));
    }
    const path = join(directory, 'kronomind.db');
    const old = openConnection(path);
    expect(
      runMigrations({ db: old, directory: earlierOnly, now: toTimestamp(new Date('2026-01-01')) }).ok,
    ).toBe(true);
    old.exec(CALLER);
    old.exec(`
      INSERT INTO read_record (id, namespace, caller_id, read_at, kind, outcome, fact_ids)
        VALUES ('r-1', 'repo:example', 'c-1', '${AT}', 'recall', 'ok', '["f-1","f-2"]');
      INSERT INTO read_record (id, namespace, caller_id, read_at, kind, outcome, fact_ids)
        VALUES ('r-2', 'repo:example', NULL, '2026-06-02T00:00:00.000Z', 'refused', 'unauthorized', '[]');
    `);
    old.close();

    const opened = openSqliteMemoryStore({ path, ...FIXTURE_MODEL });
    if (!opened.ok) throw new Error(opened.error.message);
    closeLater(() => void opened.value.close());
    const listed = await opened.value.listReadRecords({
      namespace: 'repo:example',
      callerId: null,
      factId: null,
      readFrom: null,
      readUntil: null,
      limit: 10,
    });

    expect(listed.ok && listed.value).toEqual([
      {
        id: 'r-2',
        namespace: 'repo:example',
        callerId: null,
        readAt: '2026-06-02T00:00:00.000Z',
        kind: 'refused',
        outcome: 'unauthorized',
        factIds: [],
      },
      {
        id: 'r-1',
        namespace: 'repo:example',
        callerId: 'c-1',
        readAt: AT,
        kind: 'recall',
        outcome: 'ok',
        factIds: ['f-1', 'f-2'],
      },
    ]);
  });
});
