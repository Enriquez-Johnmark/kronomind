// Throwaway checks for EPIC-10: the Postgres facts its design relies on. Not the implementation.
// Run from this folder, after `npm ci`, with the address of a database it may write to:
//   PGUSER=... PGPASSWORD=... KRONOMIND_TEST_POSTGRES_URL=postgres://127.0.0.1:5433/db node spike.mjs
// The user and the password come from libpq's variables, so the address holds none.
// Every table it makes is temporary and goes with its connection.
import pg from 'pg';

const url = process.env.KRONOMIND_TEST_POSTGRES_URL;
if (!url) {
  console.error('Set KRONOMIND_TEST_POSTGRES_URL to a database the spike may write to.');
  process.exit(2);
}

let failed = 0;
function check(name, passed, detail = '') {
  if (!passed) failed += 1;
  console.log(`${passed ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
}
async function connect() {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  return client;
}

const a = await connect();
const b = await connect();

// P1: the versions.
const version = (await a.query('SHOW server_version_num')).rows[0].server_version_num;
await a.query('CREATE EXTENSION IF NOT EXISTS vector');
const vector = (await a.query("SELECT extversion FROM pg_extension WHERE extname = 'vector'")).rows[0];
check('P1: the server is PostgreSQL 18 and pgvector is 0.8', Number(version) >= 180000 && vector.extversion.startsWith('0.8.'), `server_version_num ${version}, vector ${vector.extversion}`);

// P2: whether a role that is not a superuser may create the extension.
const trusted = (await a.query("SELECT trusted FROM pg_available_extension_versions WHERE name = 'vector' AND version = $1", [vector.extversion])).rows[0];
console.log(`INFO  P2: the vector extension is ${trusted.trusted ? '' : 'not '}marked trusted`);

// P3: a Timestamp written as text into timestamptz reads back as the same text, in any session time zone.
await a.query('CREATE TEMP TABLE t3 (at timestamptz NOT NULL)');
const written = ['2026-06-01T00:00:00.000Z', '2026-11-29T23:59:59.999Z', '1970-01-01T00:00:00.001Z'];
for (const at of written) await a.query('INSERT INTO t3 (at) VALUES ($1::timestamptz)', [at]);
const readBack = async () =>
  (await a.query(`SELECT to_char(at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS at FROM t3 ORDER BY at`)).rows.map((row) => row.at);
await a.query("SET TIME ZONE 'UTC'");
const inUtc = await readBack();
await a.query("SET TIME ZONE 'Asia/Manila'");
const inManila = await readBack();
const sorted = [...written].sort();
check('P3: a timestamp reads back as the same fixed-width text, whatever the session time zone', JSON.stringify(inUtc) === JSON.stringify(sorted) && JSON.stringify(inManila) === JSON.stringify(sorted), inManila.join(', '));
await a.query("SET TIME ZONE 'UTC'");

// P4 (Q-67): can a WITHOUT OVERLAPS constraint be partial, for live facts only?
await a.query('CREATE TEMP TABLE t4 (subject text, predicate text, valid tstzrange, invalidated_at timestamptz)');
let partialUnique = 'accepted';
try {
  await a.query('ALTER TABLE t4 ADD CONSTRAINT t4_live UNIQUE (subject, predicate, valid WITHOUT OVERLAPS) WHERE (invalidated_at IS NULL)');
} catch (error) {
  partialUnique = `refused: ${error.message}`;
}
console.log(`INFO  P4: a partial UNIQUE ... WITHOUT OVERLAPS constraint is ${partialUnique}`);
let partialExclusion = 'accepted';
try {
  await a.query('CREATE EXTENSION IF NOT EXISTS btree_gist');
  await a.query('ALTER TABLE t4 ADD CONSTRAINT t4_live_exclusion EXCLUDE USING gist (subject WITH =, predicate WITH =, valid WITH &&) WHERE (invalidated_at IS NULL)');
} catch (error) {
  partialExclusion = `refused: ${error.message}`;
}
console.log(`INFO  P4: a partial EXCLUDE USING gist constraint is ${partialExclusion}`);

// P5: a transaction-scoped advisory lock on a namespace makes a second commit on it wait, and not one on another.
const lockSql = 'SELECT pg_advisory_xact_lock(hashtextextended($1, 0))';
await a.query('BEGIN');
await a.query(lockSql, ['repo:one']);
await b.query('BEGIN');
const otherStarted = Date.now();
await b.query(lockSql, ['repo:two']);
const otherWaited = Date.now() - otherStarted;
await b.query('COMMIT');
await b.query('BEGIN');
const sameStarted = Date.now();
const sameLocked = b.query(lockSql, ['repo:one']).then(() => Date.now() - sameStarted);
await new Promise((resolve) => setTimeout(resolve, 400));
await a.query('COMMIT');
const sameWaited = await sameLocked;
await b.query('COMMIT');
check('P5: a lock on one namespace waits for the commit that holds it, and a lock on another does not', sameWaited >= 380 && otherWaited < 100, `same ${sameWaited} ms, other ${otherWaited} ms`);

// P6: the keyword lane, with the 'simple' configuration and one phrase per term, joined with OR.
await a.query('CREATE TEMP TABLE t6 (id text, statement text)');
const statements = [
  ['f1', 'The app uses PostgreSQL 16 in production.'],
  ['f2', 'Tests run on better-sqlite3 13.'],
  ['f3', 'The café menu is in Kubernetes.'],
  ['f4', 'PostgreSQL, PostgreSQL and more PostgreSQL.'],
];
for (const [id, statement] of statements) await a.query('INSERT INTO t6 VALUES ($1, $2)', [id, statement]);
const search = async (terms) =>
  (
    await a.query(
      `WITH q AS (SELECT string_agg(phraseto_tsquery('simple', term)::text, ' | ')::tsquery AS query
                  FROM unnest($1::text[]) AS term
                  WHERE numnode(phraseto_tsquery('simple', term)) > 0)
       SELECT id FROM t6, q WHERE to_tsvector('simple', statement) @@ q.query
       ORDER BY ts_rank_cd(to_tsvector('simple', statement), q.query) DESC, id`,
      [terms],
    )
  ).rows.map((row) => row.id);
check('P6: a term matches case-insensitively, and more occurrences rank higher', JSON.stringify(await search(['postgresql'])) === JSON.stringify(['f4', 'f1']), (await search(['postgresql'])).join(', '));
check('P6: a hyphenated term matches as a phrase', JSON.stringify(await search(['better-sqlite3'])) === JSON.stringify(['f2']), (await search(['better-sqlite3'])).join(', '));
check('P6: terms are joined with OR', JSON.stringify((await search(['kubernetes', 'better-sqlite3'])).sort()) === JSON.stringify(['f2', 'f3']));
const syntax = await search(['a:b', '&', '!x', "it's", '(paren)']);
check('P6: characters that are tsquery syntax are only text', Array.isArray(syntax), `matched ${syntax.length}`);
console.log(`INFO  P6: 'cafe' matches 'café': ${(await search(['cafe'])).includes('f3')} (FTS5's default tokeniser removes diacritics)`);

// P7: an exact cosine distance in pgvector, with vectors of any size in a column without one.
await a.query('CREATE TEMP TABLE t7 (id text, embedding vector NOT NULL)');
await a.query("INSERT INTO t7 VALUES ('v1', '[1,0,0]'), ('v2', '[0.6,0.8,0]'), ('v3', '[1,0]')");
const distance = (await a.query("SELECT embedding <=> '[1,0,0]'::vector AS d FROM t7 WHERE id = 'v2'")).rows[0].d;
check('P7: the cosine distance of [0.6,0.8,0] from [1,0,0] is 0.4', Math.abs(distance - 0.4) < 1e-6, String(distance));
let mixed = 'answered';
try {
  await a.query("SELECT embedding <=> '[1,0,0]'::vector FROM t7");
} catch (error) {
  mixed = `refused: ${error.message}`;
}
console.log(`INFO  P7: comparing vectors of different sizes is ${mixed}`);

await a.end();
await b.end();
console.log(failed === 0 ? 'ALL CHECKS PASS' : `${failed} CHECK(S) FAILED`);
process.exit(failed === 0 ? 0 : 1);
