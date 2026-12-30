// What is left of a purged text in the files of a PostgreSQL database, step by step. It reads the
// files through SQL, so the role must be a superuser. It makes a database of its own and drops it.
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import pg from 'pg';

const ADMIN_URL = process.env.KRONOMIND_TEST_POSTGRES_URL;
if (!ADMIN_URL) throw new Error('Set KRONOMIND_TEST_POSTGRES_URL to a database a superuser can open.');
const MARKER = 'ZEBRA7731';
const OWNER = 'spike_purge_owner';
const OTHER = 'spike_purge_other';
const DATABASE = 'spike_purge';
const MIGRATIONS = new URL('../../packages/storage/migrations-postgres/', import.meta.url);

const urlFor = (database, user) => {
  const url = new URL(ADMIN_URL);
  url.pathname = `/${database}`;
  if (user) [url.username, url.password] = [user, 'invented'];
  return url.toString();
};
const connect = async (url) => {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  return client;
};

const admin = await connect(ADMIN_URL);
await admin.query(`DROP DATABASE IF EXISTS ${DATABASE}`);
await admin.query(`DROP ROLE IF EXISTS ${OWNER}`);
await admin.query(`DROP ROLE IF EXISTS ${OTHER}`);
await admin.query(`CREATE ROLE ${OWNER} LOGIN PASSWORD 'invented'`);
await admin.query(`CREATE DATABASE ${DATABASE} OWNER ${OWNER}`);
const superuser = await connect(urlFor(DATABASE));
await superuser.query('CREATE EXTENSION vector');
// The owner is an ordinary role that owns the database, as a deployment's role would be.
const owner = await connect(urlFor(DATABASE, OWNER));

/**
 * The names of the files that hold the marker, as written or in lower case as the keyword index
 * stores it: those of the database, by relation, and the write-ahead log.
 */
async function findMarker() {
  await superuser.query('CHECKPOINT');
  const { rows } = await superuser.query(
    `WITH here AS (SELECT oid FROM pg_database WHERE datname = current_database()),
     data AS (
       SELECT 'base/' || here.oid || '/' || name AS path, split_part(split_part(name, '.', 1), '_', 1) AS node
       FROM here, pg_ls_dir('base/' || here.oid) AS name WHERE name ~ '^[0-9]'
     )
     SELECT coalesce((SELECT CASE WHEN c.relname LIKE 'pg_toast_%'
                              THEN 'toast of ' || (SELECT o.relname FROM pg_class o WHERE o.reltoastrelid = c.oid)
                              ELSE c.relname END
                      FROM pg_class c WHERE pg_relation_filenode(c.oid)::text = data.node LIMIT 1),
                     'a file of no table') AS place
     FROM data CROSS JOIN unnest($1::bytea[]) AS form
     WHERE position(form IN coalesce(pg_read_binary_file(path, true), ''::bytea)) > 0
     UNION ALL
     SELECT 'write-ahead log' FROM pg_ls_waldir() w CROSS JOIN unnest($1::bytea[]) AS form
     WHERE position(form IN pg_read_binary_file('pg_wal/' || w.name, true)) > 0`,
    [[Buffer.from(MARKER), Buffer.from(MARKER.toLowerCase())]],
  );
  return [...new Set(rows.map((row) => row.place))].sort();
}

const report = async (label) => console.log(`${label}\n    ${(await findMarker()).join(', ') || 'nowhere'}`);

for (const file of ['0019_baseline.sql', '0020_add_caller_can_approve.sql'])
  await owner.query(readFileSync(new URL(file, MIGRATIONS), 'utf8'));
const NOW = '2026-12-30T00:00:00.000Z';
await owner.query(`INSERT INTO entity (id, namespace, type, name, name_key, created_at) VALUES ('e-1','spike','account','Example Co','example co',$1)`, [NOW]);
// One short text, and one long and hard to compress, so that it is stored out of line.
const long = `${MARKER} ${randomBytes(12_000).toString('base64')} ${MARKER}`;
for (const [id, content] of [['s-1', `${MARKER} asked for a refund.`], ['s-2', long], ['s-3', 'Unrelated.']]) {
  await owner.query(
    `INSERT INTO source (id, namespace, kind, locator, content, content_hash, observed_at, created_at)
     VALUES ($1,'spike','agent_note',$2,$3,$1,$4,$4)`,
    [id, id === 's-3' ? 'chat/3' : `chat/${MARKER}/${id}`, content, NOW],
  );
}
for (const [id, value] of [['f-1', MARKER], ['f-2', MARKER], ['f-3', 'Unrelated.']])
  await owner.query(
    `INSERT INTO fact (id, namespace, subject_entity_id, predicate, object_value, statement, confidence, created_at)
     VALUES ($1,'spike','e-1','has_terms',$2,$3,1,$4)`,
    [id, value, `Example Co has_terms ${value}.`, NOW],
  );
await owner.query(
  `INSERT INTO proposed_change (id, namespace, stored_fact_id, kind, new_fact, source_id, reason_code, proposed_at, state)
   VALUES ('p-1','spike','f-3','correction',$1,'s-1','reported_wrong',$2,'pending')`,
  [JSON.stringify({ fact: { statement: MARKER, object: { kind: 'value', value: MARKER } }, newEntities: [] }), NOW],
);
await owner.query('ANALYZE');
await report('Before the purge:');

await owner.query('BEGIN');
await owner.query(`UPDATE source SET content='[purged]', locator=NULL, content_hash=NULL, purged_at=$1 WHERE id IN ('s-1','s-2')`, [NOW]);
await owner.query(`UPDATE fact SET invalidated_at=$1 WHERE id IN ('f-1','f-2')`, [NOW]);
await owner.query(`UPDATE fact SET statement='[purged]', object_value='[purged]', purged_at=$1 WHERE id IN ('f-1','f-2')`, [NOW]);
await owner.query(`UPDATE proposed_change SET new_fact = jsonb_set(jsonb_set(new_fact,'{fact,statement}','"[purged]"'),'{fact,object,value}','"[purged]"') WHERE id='p-1'`);
await owner.query('COMMIT');
await report('After the purge commits:');

const TABLES = ['source', 'fact', 'proposed_change', 'fact_embedding'];
for (const table of TABLES) await owner.query(`VACUUM ${table}`);
await report('After VACUUM of each table:');
for (const table of TABLES) await owner.query(`VACUUM (FULL) ${table}`);
await report('After VACUUM (FULL) of each table:');
for (const table of TABLES) await owner.query(`ANALYZE ${table}`);
await report('After ANALYZE of each table:');
const attempt = await owner.query('VACUUM (FULL) pg_statistic').then(() => 'done', (error) => error.message);
await report(`After VACUUM (FULL) pg_statistic by the database's owner (${attempt}):`);
for (let round = 0; round < 3; round += 1) {
  await superuser.query('SELECT pg_switch_wal()');
  await superuser.query('CHECKPOINT');
}
await report('After three switches of the write-ahead log, each with a checkpoint:');

// Does an open transaction hold back the old rows?
const reader = await connect(urlFor(DATABASE, OWNER));
await owner.query(
  `INSERT INTO source (id, namespace, kind, content, observed_at, created_at) VALUES ('s-9','spike','agent_note',$1,$2,$2)`,
  [`${MARKER} again.`, NOW],
);
await reader.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
await reader.query('SELECT count(*) FROM entity');
await owner.query(`UPDATE source SET content='[purged]', purged_at=$1 WHERE id='s-9'`, [NOW]);
await owner.query('VACUUM (FULL) source');
await report('A second purge, then VACUUM (FULL), while another connection has an open snapshot:');
await reader.query('COMMIT');
await owner.query('VACUUM (FULL) source');
await report('The same VACUUM (FULL), once that transaction has ended:');

// How can a program tell that old rows were kept, or that a table was skipped?
const listen = (client) => {
  const notices = [];
  client.on('notice', ({ code, routine, message, detail }) => notices.push({ code, routine, message, detail }));
  return notices;
};
const heard = listen(owner);
await reader.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
await reader.query('SELECT count(*) FROM entity');
await owner.query(`INSERT INTO source (id, namespace, kind, content, observed_at, created_at) VALUES ('s-10','spike','agent_note','x',$1,$1)`, [NOW]);
await owner.query(`UPDATE source SET content='[purged]', purged_at=$1 WHERE id='s-10'`, [NOW]);
await owner.query('VACUUM (FULL, VERBOSE) source');
console.log('What VACUUM (FULL, VERBOSE) says while a snapshot is open:\n   ', JSON.stringify(heard.splice(0)));
await reader.query('COMMIT');
await owner.query('VACUUM (FULL, VERBOSE) source');
console.log('And once it has closed:\n   ', JSON.stringify(heard.splice(0)));

await admin.query(`CREATE ROLE ${OTHER} LOGIN PASSWORD 'invented'`);
const other = await connect(urlFor(DATABASE, OTHER));
const heardByOther = listen(other);
await other.query('VACUUM (FULL, VERBOSE) pg_statistic');
console.log("What a role that does not own the database hears for pg_statistic:\n   ", JSON.stringify(heardByOther));
await other.end();

// A table a transaction has read is locked against VACUUM (FULL) until that transaction ends.
await reader.query('BEGIN');
await reader.query('SELECT count(*) FROM source');
await owner.query("SET lock_timeout = '1s'");
console.log('VACUUM (FULL) of a table an open transaction has read, with lock_timeout 1s:\n   ',
  await owner.query('VACUUM (FULL) source').then(() => 'done', (error) => `${error.code} ${error.message}`));
await reader.query('COMMIT');

// Only fact_embedding loses rows in a purge, so only it can be emptied. Does ANALYZE then forget?
const vector = `[${Array.from({ length: 384 }, (_, i) => (i % 7) / 10).join(',')}]`;
await owner.query(`INSERT INTO fact_embedding (fact_id, model, dimensions, embedding) VALUES ('f-1','spike',384,$1)`, [vector]);
await owner.query('ANALYZE fact_embedding');
await owner.query('DELETE FROM fact_embedding');
await owner.query('ANALYZE fact_embedding');
const { rows: stats } = await owner.query(
  `SELECT attname, most_common_vals IS NOT NULL OR histogram_bounds IS NOT NULL AS holds_values FROM pg_stats WHERE tablename='fact_embedding' ORDER BY attname`);
console.log('Statistics of fact_embedding once it is emptied and analysed:\n   ', JSON.stringify(stats));

for (const client of [reader, owner, superuser]) await client.end();
await admin.query(`DROP DATABASE ${DATABASE}`);
await admin.query(`DROP ROLE ${OWNER}`);
await admin.query(`DROP ROLE ${OTHER}`);
await admin.end();
