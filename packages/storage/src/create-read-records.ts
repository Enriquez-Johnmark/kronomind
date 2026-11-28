import { err, type MemoryStore, ok, type ReadRecord, ReadRecordSchema, type Result } from '@kronomind/core';
import type { Database } from 'better-sqlite3';

type ReadRecordRow = {
  readonly id: string;
  readonly namespace: string;
  readonly caller_id: string | null;
  readonly read_at: string;
  readonly kind: string;
  readonly outcome: string;
  readonly fact_ids: string;
};

function toReadRecord(row: ReadRecordRow): ReadRecord {
  return ReadRecordSchema.parse({
    id: row.id,
    namespace: row.namespace,
    callerId: row.caller_id,
    readAt: row.read_at,
    kind: row.kind,
    outcome: row.outcome,
    factIds: JSON.parse(row.fact_ids),
  });
}

type ListQuery = Parameters<MemoryStore['listReadRecords']>[0];

/**
 * The read log of a SQLite store (FL-109, ADR 0032). Read records are not memory: they are
 * written outside `commit`, with no change set and no audit entry, and touch only `read_record`.
 * The functions throw what the driver throws; the caller of these turns that into `storage_failed`.
 */
export function createReadRecords(db: Database) {
  const insertRecord = db.prepare(
    `INSERT INTO read_record (id, namespace, caller_id, read_at, kind, outcome, fact_ids)
     VALUES (@id, @namespace, @callerId, @readAt, @kind, @outcome, @factIds)`,
  );
  const isTaken = db.prepare<[string], unknown>('SELECT 1 FROM read_record WHERE id = ?');
  const isCallerOf = db.prepare<[string, string], unknown>(
    'SELECT 1 FROM caller WHERE id = ? AND namespace = ?',
  );
  // Every filter is in the text and is off when its parameter is null, so one statement serves
  // every combination. Listing by fact reads the JSON array of each record in the namespace.
  const selectRecords = db.prepare<[Record<string, unknown>], ReadRecordRow>(
    `SELECT id, namespace, caller_id, read_at, kind, outcome, fact_ids FROM read_record r
     WHERE r.namespace = @namespace
       AND (@callerId IS NULL OR r.caller_id = @callerId)
       AND (@factId IS NULL OR EXISTS (SELECT 1 FROM json_each(r.fact_ids) WHERE value = @factId))
       AND (@readFrom IS NULL OR r.read_at >= @readFrom)
       AND (@readUntil IS NULL OR r.read_at < @readUntil)
     ORDER BY r.read_at DESC, r.rowid DESC LIMIT @limit`,
  );

  return {
    recordRead(record: ReadRecord): Result<null> {
      const parsed = ReadRecordSchema.safeParse(record);
      if (!parsed.success) return err('invalid_input', 'The read record is not valid.');
      if (isTaken.get(record.id) !== undefined) {
        return err('already_exists', `The read record ${record.id} is already recorded.`);
      }
      if (record.callerId !== null && isCallerOf.get(record.callerId, record.namespace) === undefined) {
        return err('not_found', `No caller ${record.callerId} in this namespace.`);
      }
      insertRecord.run({ ...record, factIds: JSON.stringify(record.factIds) });
      return ok(null);
    },

    listReadRecords(query: ListQuery): Result<readonly ReadRecord[]> {
      if (!Number.isInteger(query.limit) || query.limit < 1) {
        return err('invalid_input', 'The limit must be a whole number of at least 1.');
      }
      return ok(selectRecords.all({ ...query }).map(toReadRecord));
    },
  };
}
