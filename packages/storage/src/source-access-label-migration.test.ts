// Tests of the fourteenth migration, which adds an access label to a source (FL-108, ADR 0031):
// its check, and the trigger that keeps source rows unchanged but for a purge, now naming the label.
import { afterEach, describe, expect, it } from 'vitest';
import { writeTimeline } from './memory-store-contract.ts';
import { openConnection } from './open-connection.ts';
import { closeLater, closeTestStores, openOnFile } from './sqlite-test-store.ts';

afterEach(closeTestStores);

const PURGE =
  "content = '[purged]', content_hash = NULL, locator = NULL, purged_at = '2026-06-02T00:00:00.000Z'";

describe('the source access label migration', () => {
  it('refuses an empty access label, and any update of one', async () => {
    const { store, path } = openOnFile();
    await writeTimeline(store);
    const db = openConnection(path);
    closeLater(() => db.close());

    expect(() =>
      db.exec(
        `INSERT INTO source (id, namespace, kind, content, observed_at, created_at, access_label)
         VALUES ('s-empty', 'repo:example', 'agent_note', 'A note', '2026-06-01T00:00:00.000Z',
                 '2026-06-01T00:00:00.000Z', '')`,
      ),
    ).toThrow('CHECK constraint failed');
    expect(() => db.exec("UPDATE source SET access_label = 'ward:a' WHERE id = 's-1'")).toThrow(
      'a source changes only by being purged once',
    );
  });

  it('refuses a purge that changes the access label, and keeps the label through a purge', async () => {
    const { store, path } = openOnFile();
    await writeTimeline(store);
    const db = openConnection(path);
    closeLater(() => db.close());
    db.exec(
      `INSERT INTO source (id, namespace, kind, content, observed_at, created_at, access_label)
       VALUES ('s-ward', 'repo:example', 'agent_note', 'A ward note', '2026-06-01T00:00:00.000Z',
               '2026-06-01T00:00:00.000Z', 'ward:a')`,
    );

    expect(() => db.exec(`UPDATE source SET ${PURGE}, access_label = NULL WHERE id = 's-ward'`)).toThrow(
      'a source changes only by being purged once',
    );
    db.exec(`UPDATE source SET ${PURGE} WHERE id = 's-ward'`);
    const kept = db.prepare("SELECT access_label FROM source WHERE id = 's-ward'").get();
    expect(kept).toEqual({ access_label: 'ward:a' });
  });
});
