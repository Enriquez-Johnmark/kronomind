import {
  type Caller,
  CallerSchema,
  type CallerToken,
  err,
  FactUsageSchema,
  type MemoryStore,
  ok,
  type ReadRecord,
  ReadRecordSchema,
  type Result,
  TimestampSchema,
} from '@kronomind/core';
import type pg from 'pg';
import { postgresStatement, queryRows, runStatement } from './postgres-statement.ts';

// What a Postgres store writes outside `commit`, as the SQLite store does: callers and their
// tokens (FL-106), the read log (FL-109) and fact usage (FL-055). None of it is memory, so none of
// it builds a change set or writes an audit entry.

type CallerRow = {
  readonly id: string;
  readonly namespace: string;
  readonly name: string;
  readonly access_labels: string;
  readonly created_at: string;
  readonly revoked_at: string | null;
};

type ReadRecordRow = {
  readonly id: string;
  readonly namespace: string;
  readonly caller_id: string | null;
  readonly read_at: string;
  readonly kind: string;
  readonly outcome: string;
  readonly fact_ids: string;
};

function toCaller(row: CallerRow): Caller {
  return CallerSchema.parse({
    id: row.id,
    namespace: row.namespace,
    name: row.name,
    accessLabels: JSON.parse(row.access_labels),
    createdAt: row.created_at,
    revokedAt: row.revoked_at,
  });
}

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

const STATEMENTS = {
  insertCaller: postgresStatement(
    'b_insert_caller',
    `INSERT INTO caller (id, namespace, name, access_labels, created_at, revoked_at)
     VALUES (@id, @namespace, @name, @accessLabels::jsonb, @createdAt, @revokedAt)`,
  ),
  insertToken: postgresStatement(
    'b_insert_token',
    `INSERT INTO caller_token (id, caller_id, namespace, digest, created_at, revoked_at)
     VALUES (@id, @callerId, @namespace, @digest, @createdAt, @revokedAt)`,
  ),
  isTaken: postgresStatement(
    'b_is_taken',
    `SELECT 1 FROM caller WHERE id = @callerId
     UNION ALL SELECT 1 FROM caller_token WHERE id = @tokenId OR digest = @digest`,
  ),
  byDigest: postgresStatement(
    'b_caller_by_digest',
    `SELECT c.id, c.namespace, c.name, c.access_labels, c.created_at, c.revoked_at
     FROM caller_token t JOIN caller c ON c.id = t.caller_id
     WHERE t.digest = @digest AND t.namespace = @namespace AND c.namespace = @namespace
       AND t.revoked_at IS NULL AND c.revoked_at IS NULL`,
  ),
  caller: postgresStatement(
    'b_caller',
    'SELECT revoked_at FROM caller WHERE id = @id AND namespace = @namespace',
  ),
  token: postgresStatement(
    'b_token',
    'SELECT revoked_at FROM caller_token WHERE id = @id AND namespace = @namespace',
  ),
  revokeCaller: postgresStatement(
    'b_revoke_caller',
    'UPDATE caller SET revoked_at = @revokedAt WHERE id = @callerId AND namespace = @namespace AND revoked_at IS NULL',
  ),
  revokeToken: postgresStatement(
    'b_revoke_token',
    'UPDATE caller_token SET revoked_at = @revokedAt WHERE id = @tokenId AND namespace = @namespace AND revoked_at IS NULL',
  ),
  callers: postgresStatement(
    'b_callers',
    `SELECT id, namespace, name, access_labels, created_at, revoked_at FROM caller
     WHERE namespace = @namespace ORDER BY created_at, id COLLATE "C"`,
  ),
  tokensOf: postgresStatement(
    'b_tokens_of',
    'SELECT id, created_at, revoked_at FROM caller_token WHERE caller_id = @callerId ORDER BY created_at, id COLLATE "C"',
  ),
  insertRead: postgresStatement(
    'b_insert_read',
    `INSERT INTO read_record (id, namespace, caller_id, read_at, kind, outcome, fact_ids)
     VALUES (@id, @namespace, @callerId, @readAt, @kind, @outcome, @factIds::jsonb)`,
  ),
  isReadTaken: postgresStatement('b_is_read_taken', 'SELECT 1 FROM read_record WHERE id = @id'),
  isCallerOf: postgresStatement(
    'b_is_caller_of',
    'SELECT 1 FROM caller WHERE id = @callerId AND namespace = @namespace',
  ),
  // Every filter is in the text and is off when its parameter is null, as in SQLite.
  reads: postgresStatement(
    'b_reads',
    `SELECT id, namespace, caller_id, read_at, kind, outcome, fact_ids FROM read_record r
     WHERE r.namespace = @namespace
       AND (@callerId::text IS NULL OR r.caller_id = @callerId::text)
       AND (@factId::text IS NULL OR r.fact_ids @> jsonb_build_array(@factId::text))
       AND (@readFrom::timestamptz IS NULL OR r.read_at >= @readFrom::timestamptz)
       AND (@readUntil::timestamptz IS NULL OR r.read_at < @readUntil::timestamptz)
     ORDER BY r.read_at DESC, r.seq DESC LIMIT @limit`,
  ),
  // One statement for every fact of a result. A fact outside the namespace is skipped.
  upsertUsage: postgresStatement(
    'b_upsert_usage',
    `INSERT INTO fact_usage (fact_id, namespace, last_recalled_at, recall_count)
     SELECT f.id, f.namespace, @recalledAt, 1 FROM fact f
     WHERE f.namespace = @namespace AND f.id = ANY (@factIds::text[])
     ON CONFLICT (fact_id) DO UPDATE SET last_recalled_at = excluded.last_recalled_at,
       recall_count = fact_usage.recall_count + 1`,
  ),
  startTracking: postgresStatement(
    'b_start_tracking',
    `INSERT INTO fact_usage_tracking (namespace, started_at) VALUES (@namespace, @recalledAt)
     ON CONFLICT (namespace) DO NOTHING`,
  ),
  usage: postgresStatement(
    'b_usage',
    'SELECT fact_id, last_recalled_at, recall_count FROM fact_usage WHERE fact_id = @factId AND namespace = @namespace',
  ),
  trackingStart: postgresStatement(
    'b_tracking_start',
    'SELECT started_at FROM fact_usage_tracking WHERE namespace = @namespace',
  ),
} as const;

/** Runs a function in a transaction on one client of the pool: all its writes, or none. */
async function inTransaction<Value>(pool: pg.Pool, run: (client: pg.PoolClient) => Promise<Result<Value>>) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await run(client);
    await client.query(result.ok ? 'COMMIT' : 'ROLLBACK');
    return result;
  } catch (cause) {
    await client.query('ROLLBACK').catch(() => {});
    throw cause;
  } finally {
    client.release();
  }
}

const isFound = async (rows: Promise<unknown[]>) => (await rows).length > 0;

/**
 * Builds the callers, the read log and the usage methods of a Postgres store. They throw what the
 * driver throws; the caller turns that into `storage_failed`.
 */
export function createPostgresBookkeeping(pool: pg.Pool) {
  const revoke = async (
    statement: (typeof STATEMENTS)['caller'],
    query: { id: string; namespace: string },
    what: string,
    run: () => Promise<unknown>,
  ): Promise<Result<null>> => {
    const [found] = await queryRows<{ revoked_at: string | null }>(pool, statement, query);
    if (found === undefined) return err('not_found', `No ${what} in this namespace.`);
    if (found.revoked_at !== null) return err('already_invalidated', `The ${what} is already revoked.`);
    await run();
    return ok(null);
  };

  return {
    createCaller(input: Parameters<MemoryStore['createCaller']>[0]): Promise<Result<null>> {
      const { caller, token } = input;
      if (token.callerId !== caller.id || token.namespace !== caller.namespace) {
        return Promise.resolve(
          err('invalid_input', `The token ${token.id} is not of the caller ${caller.id} in its namespace.`),
        );
      }
      return inTransaction(pool, async (client) => {
        const taken = { callerId: caller.id, tokenId: token.id, digest: token.digest };
        if (await isFound(queryRows(client, STATEMENTS.isTaken, taken))) {
          return err('already_exists', `The caller ${caller.id} or its token is already recorded.`);
        }
        await runStatement(client, STATEMENTS.insertCaller, {
          ...caller,
          accessLabels: JSON.stringify(caller.accessLabels),
        });
        await runStatement(client, STATEMENTS.insertToken, { ...token });
        return ok(null);
      });
    },

    addCallerToken(token: CallerToken): Promise<Result<null>> {
      return inTransaction(pool, async (client) => {
        const [owner] = await queryRows<{ revoked_at: string | null }>(client, STATEMENTS.caller, {
          id: token.callerId,
          namespace: token.namespace,
        });
        if (owner === undefined) return err('not_found', `No caller ${token.callerId} in this namespace.`);
        if (owner.revoked_at !== null)
          return err('already_invalidated', `The caller ${token.callerId} is revoked.`);
        if (
          await isFound(
            queryRows(client, STATEMENTS.isTaken, { callerId: '', tokenId: token.id, digest: token.digest }),
          )
        ) {
          return err('already_exists', `The token ${token.id} or its digest is already recorded.`);
        }
        await runStatement(client, STATEMENTS.insertToken, { ...token });
        return ok(null);
      });
    },

    revokeCaller(input: Parameters<MemoryStore['revokeCaller']>[0]) {
      return revoke(
        STATEMENTS.caller,
        { id: input.callerId, namespace: input.namespace },
        `caller ${input.callerId}`,
        () => runStatement(pool, STATEMENTS.revokeCaller, { ...input }),
      );
    },

    revokeCallerToken(input: Parameters<MemoryStore['revokeCallerToken']>[0]) {
      return revoke(
        STATEMENTS.token,
        { id: input.tokenId, namespace: input.namespace },
        `caller token ${input.tokenId}`,
        () => runStatement(pool, STATEMENTS.revokeToken, { ...input }),
      );
    },

    async listCallers(query: Parameters<MemoryStore['listCallers']>[0]) {
      const listed = [];
      for (const row of await queryRows<CallerRow>(pool, STATEMENTS.callers, {
        namespace: query.namespace,
      })) {
        const tokens = await queryRows<{ id: string; created_at: string; revoked_at: string | null }>(
          pool,
          STATEMENTS.tokensOf,
          { callerId: row.id },
        );
        listed.push({
          caller: toCaller(row),
          tokens: tokens.map((token) => ({
            id: token.id,
            createdAt: TimestampSchema.parse(token.created_at),
            revokedAt: token.revoked_at === null ? null : TimestampSchema.parse(token.revoked_at),
          })),
        });
      }
      return ok(listed);
    },

    async findCallerByTokenDigest(query: Parameters<MemoryStore['findCallerByTokenDigest']>[0]) {
      const [row] = await queryRows<CallerRow>(pool, STATEMENTS.byDigest, { ...query });
      return ok(row === undefined ? null : toCaller(row));
    },

    async recordRead(record: ReadRecord): Promise<Result<null>> {
      if (!ReadRecordSchema.safeParse(record).success)
        return err('invalid_input', 'The read record is not valid.');
      if (await isFound(queryRows(pool, STATEMENTS.isReadTaken, { id: record.id }))) {
        return err('already_exists', `The read record ${record.id} is already recorded.`);
      }
      if (
        record.callerId !== null &&
        !(await isFound(
          queryRows(pool, STATEMENTS.isCallerOf, { callerId: record.callerId, namespace: record.namespace }),
        ))
      ) {
        return err('not_found', `No caller ${record.callerId} in this namespace.`);
      }
      await runStatement(pool, STATEMENTS.insertRead, { ...record, factIds: JSON.stringify(record.factIds) });
      return ok(null);
    },

    async listReadRecords(
      query: Parameters<MemoryStore['listReadRecords']>[0],
    ): Promise<Result<readonly ReadRecord[]>> {
      if (!Number.isInteger(query.limit) || query.limit < 1) {
        return err('invalid_input', 'The limit must be a whole number of at least 1.');
      }
      return ok((await queryRows<ReadRecordRow>(pool, STATEMENTS.reads, { ...query })).map(toReadRecord));
    },

    recordFactUsage(usage: Parameters<MemoryStore['recordFactUsage']>[0]): Promise<Result<null>> {
      return inTransaction(pool, async (client) => {
        const written = await runStatement(client, STATEMENTS.upsertUsage, {
          namespace: usage.namespace,
          factIds: [...new Set(usage.factIds)],
          recalledAt: usage.recalledAt,
        });
        if (written > 0) {
          await runStatement(client, STATEMENTS.startTracking, {
            namespace: usage.namespace,
            recalledAt: usage.recalledAt,
          });
        }
        return ok(null);
      });
    },

    async getFactUsage(query: Parameters<MemoryStore['getFactUsage']>[0]) {
      const [row] = await queryRows<{ fact_id: string; last_recalled_at: string; recall_count: number }>(
        pool,
        STATEMENTS.usage,
        { ...query },
      );
      if (row === undefined) return ok(null);
      return ok(
        FactUsageSchema.parse({
          factId: row.fact_id,
          lastRecalledAt: row.last_recalled_at,
          recallCount: row.recall_count,
        }),
      );
    },

    async getUsageTrackingStart(query: Parameters<MemoryStore['getUsageTrackingStart']>[0]) {
      const [row] = await queryRows<{ started_at: string }>(pool, STATEMENTS.trackingStart, { ...query });
      return ok(row === undefined ? null : TimestampSchema.parse(row.started_at));
    },
  };
}
