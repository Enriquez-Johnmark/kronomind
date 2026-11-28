import {
  type Caller,
  CallerSchema,
  type CallerToken,
  err,
  type MemoryStore,
  ok,
  type Result,
  TimestampSchema,
} from '@kronomind/core';
import type { Database } from 'better-sqlite3';

type CallerRow = {
  readonly id: string;
  readonly namespace: string;
  readonly name: string;
  readonly access_labels: string;
  readonly created_at: string;
  readonly revoked_at: string | null;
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

/**
 * The caller methods of a SQLite store (FL-106, ADR 0030). Callers are not memory: they are
 * written outside `commit`, with no change set and no audit entry, and touch only `caller` and
 * `caller_token`. The functions throw what the driver throws; the caller of these turns that
 * into `storage_failed`.
 */
export function createCallers(db: Database) {
  const insertCaller = db.prepare(
    `INSERT INTO caller (id, namespace, name, access_labels, created_at, revoked_at)
     VALUES (@id, @namespace, @name, @accessLabels, @createdAt, @revokedAt)`,
  );
  const insertToken = db.prepare(
    `INSERT INTO caller_token (id, caller_id, namespace, digest, created_at, revoked_at)
     VALUES (@id, @callerId, @namespace, @digest, @createdAt, @revokedAt)`,
  );
  const isTaken = db.prepare<{ callerId: string; tokenId: string; digest: string }, unknown>(
    `SELECT 1 FROM caller WHERE id = @callerId
     UNION ALL SELECT 1 FROM caller_token WHERE id = @tokenId OR digest = @digest`,
  );
  const selectByDigest = db.prepare<{ namespace: string; digest: string }, CallerRow>(
    `SELECT c.id, c.namespace, c.name, c.access_labels, c.created_at, c.revoked_at
     FROM caller_token t JOIN caller c ON c.id = t.caller_id
     WHERE t.digest = @digest AND t.namespace = @namespace AND c.namespace = @namespace
       AND t.revoked_at IS NULL AND c.revoked_at IS NULL`,
  );
  const selectCaller = db.prepare<[string, string], { revoked_at: string | null }>(
    'SELECT revoked_at FROM caller WHERE id = ? AND namespace = ?',
  );
  const selectToken = db.prepare<[string, string], { revoked_at: string | null }>(
    'SELECT revoked_at FROM caller_token WHERE id = ? AND namespace = ?',
  );
  const revokeCallerRow = db.prepare(
    'UPDATE caller SET revoked_at = @revokedAt WHERE id = @callerId AND namespace = @namespace AND revoked_at IS NULL',
  );
  const revokeTokenRow = db.prepare(
    'UPDATE caller_token SET revoked_at = @revokedAt WHERE id = @tokenId AND namespace = @namespace AND revoked_at IS NULL',
  );
  const addToken = db.transaction((token: CallerToken): Result<null> => {
    const owner = selectCaller.get(token.callerId, token.namespace);
    if (owner === undefined) return err('not_found', `No caller ${token.callerId} in this namespace.`);
    if (owner.revoked_at !== null)
      return err('already_invalidated', `The caller ${token.callerId} is revoked.`);
    if (isTaken.get({ callerId: '', tokenId: token.id, digest: token.digest }) !== undefined) {
      return err('already_exists', `The token ${token.id} or its digest is already recorded.`);
    }
    insertToken.run(token);
    return ok(null);
  });
  const revoke = (
    found: { revoked_at: string | null } | undefined,
    what: string,
    run: () => void,
  ): Result<null> => {
    if (found === undefined) return err('not_found', `No ${what} in this namespace.`);
    if (found.revoked_at !== null) return err('already_invalidated', `The ${what} is already revoked.`);
    run();
    return ok(null);
  };
  const selectCallers = db.prepare<[string], CallerRow>(
    `SELECT id, namespace, name, access_labels, created_at, revoked_at FROM caller
     WHERE namespace = ? ORDER BY created_at, id`,
  );
  const selectTokensOf = db.prepare<[string], { id: string; created_at: string; revoked_at: string | null }>(
    'SELECT id, created_at, revoked_at FROM caller_token WHERE caller_id = ? ORDER BY created_at, id',
  );
  const create = db.transaction((input: Parameters<MemoryStore['createCaller']>[0]): Result<null> => {
    const { caller, token } = input;
    if (token.callerId !== caller.id || token.namespace !== caller.namespace) {
      return err(
        'invalid_input',
        `The token ${token.id} is not of the caller ${caller.id} in its namespace.`,
      );
    }
    if (isTaken.get({ callerId: caller.id, tokenId: token.id, digest: token.digest }) !== undefined) {
      return err('already_exists', `The caller ${caller.id} or its token is already recorded.`);
    }
    insertCaller.run({ ...caller, accessLabels: JSON.stringify(caller.accessLabels) });
    insertToken.run(token);
    return ok(null);
  });

  return {
    createCaller(input: Parameters<MemoryStore['createCaller']>[0]): Result<null> {
      return create(input);
    },
    addCallerToken(token: CallerToken): Result<null> {
      return addToken(token);
    },
    revokeCaller(input: Parameters<MemoryStore['revokeCaller']>[0]): Result<null> {
      return revoke(selectCaller.get(input.callerId, input.namespace), `caller ${input.callerId}`, () =>
        revokeCallerRow.run(input),
      );
    },
    revokeCallerToken(input: Parameters<MemoryStore['revokeCallerToken']>[0]): Result<null> {
      return revoke(selectToken.get(input.tokenId, input.namespace), `caller token ${input.tokenId}`, () =>
        revokeTokenRow.run(input),
      );
    },
    listCallers(query: Parameters<MemoryStore['listCallers']>[0]) {
      return selectCallers.all(query.namespace).map((row) => ({
        caller: toCaller(row),
        tokens: selectTokensOf.all(row.id).map((tokenRow) => ({
          id: tokenRow.id,
          createdAt: TimestampSchema.parse(tokenRow.created_at),
          revokedAt: tokenRow.revoked_at === null ? null : TimestampSchema.parse(tokenRow.revoked_at),
        })),
      }));
    },
    findCallerByTokenDigest(query: Parameters<MemoryStore['findCallerByTokenDigest']>[0]): Caller | null {
      const row = selectByDigest.get(query);
      return row === undefined ? null : toCaller(row);
    },
  };
}
