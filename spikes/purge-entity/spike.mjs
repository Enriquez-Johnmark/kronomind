// Can the name of an entity be erased from the files of a database? The same steps on SQLite and on
// PostgreSQL, each on a database of its own built from the project's migrations plus a draft.
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import pg from 'pg';
import * as sqliteVec from 'sqlite-vec';

const ADMIN_URL = process.env.KRONOMIND_TEST_POSTGRES_URL;
if (!ADMIN_URL) throw new Error('Set KRONOMIND_TEST_POSTGRES_URL to a database a superuser can open.');
const NAME = 'ZEBRA7731 Reyes';
const NAME_KEY = NAME.toLowerCase();
const FORMS = [Buffer.from('ZEBRA7731'), Buffer.from('zebra7731')];
const NOW = '2026-12-30T00:00:00.000Z';
const storage = (path) => new URL(`../../packages/storage/${path}`, import.meta.url);
const read = (url) => readFileSync(url, 'utf8');
const migrations = (folder) =>
  readdirSync(storage(folder)).filter((name) => name.endsWith('.sql') && name < '0021').sort()
    .map((name) => read(storage(`${folder}${name}`)));

// The rows, as plain SQL both databases take. e-2 stands for another person in the same note.
const FILL = [
  `INSERT INTO entity (id, namespace, type, name, name_key, created_at) VALUES
     ('e-1','spike','person','${NAME}','${NAME_KEY}','${NOW}'), ('e-2','spike','person','Ben','ben','${NOW}')`,
  `INSERT INTO source (id, namespace, kind, content, observed_at, created_at) VALUES
     ('s-1','spike','agent_note','${NAME} and Ben.','${NOW}','${NOW}')`,
  `INSERT INTO fact (id, namespace, subject_entity_id, predicate, object_value, statement, confidence, created_at) VALUES
     ('f-1','spike','e-1','works_at','Example Co','${NAME} works at Example Co.',1,'${NOW}'),
     ('f-2','spike','e-2','works_at','Example Co','Ben works at Example Co.',1,'${NOW}')`,
];
const PURGE_FACT_AND_SOURCE = [
  `UPDATE fact SET invalidated_at='${NOW}' WHERE id='f-1'`,
  `UPDATE fact SET statement='[purged]', object_value='[purged]', purged_at='${NOW}' WHERE id='f-1'`,
  `UPDATE source SET content='[purged]', content_hash=NULL, locator=NULL, purged_at='${NOW}' WHERE id='s-1'`,
];
const PURGE_ENTITY = `UPDATE entity SET name='[purged]', name_key='[purged] ' || id, purged_at='${NOW}' WHERE id='e-1'`;
const REFUSED = {
  'renaming an entity': `UPDATE entity SET name='Other', name_key='other' WHERE id='e-2'`,
  'purging an entity a fact still names': `UPDATE entity SET name='[purged]', name_key='[purged] ' || id, purged_at='${NOW}' WHERE id='e-2'`,
  'purging it twice': PURGE_ENTITY,
  'deleting it': `DELETE FROM entity WHERE id='e-1'`,
};
const SAME_NAME_AGAIN = `INSERT INTO entity (id, namespace, type, name, name_key, created_at)
  VALUES ('e-3','spike','person','${NAME}','${NAME_KEY}','${NOW}')`;

async function runSteps(label, run, findName, clear) {
  const say = async (step) => console.log(`  ${step}: ${(await findName()).join(', ') || 'nowhere'}`);
  console.log(label);
  for (const statement of FILL) await run(statement);
  await say('Before the purge, the name is in');
  const early = await run(PURGE_ENTITY).then(() => 'allowed', (error) => `refused, "${error.message}"`);
  console.log(`  Purging the entity before its facts: ${early}`);
  for (const statement of PURGE_FACT_AND_SOURCE) await run(statement);
  await clear.today();
  await say("After the purge of the note and its fact, cleared as today's command does");
  await run(PURGE_ENTITY);
  await say('After the purge of the entity commits');
  await clear.today();
  await say("After today's clearing again");
  await clear.withEntity();
  await say('After clearing the entity table too');
  for (const [what, statement] of Object.entries(REFUSED))
    console.log(`  ${what}: ${await run(statement).then(() => 'ALLOWED', () => 'refused')}`);
  await run(SAME_NAME_AGAIN);
  console.log('  The same name can be recorded again, as a new entity.');
}

const folder = mkdtempSync(join(tmpdir(), 'purge-entity-'));
const path = join(folder, 'memory.db');
const db = new Database(path);
sqliteVec.load(db);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
for (const sql of [...migrations('migrations/'), read(new URL('draft-sqlite.sql', import.meta.url))]) db.exec(sql);
const clearFile = async () => {
  db.exec('VACUUM');
  db.pragma('wal_checkpoint(TRUNCATE)');
};
await runSteps(
  `SQLite ${db.prepare('SELECT sqlite_version()').pluck().get()}`,
  async (sql) => db.exec(sql),
  async () => readdirSync(folder).filter((file) => FORMS.some((form) => readFileSync(join(folder, file)).includes(form))),
  { today: clearFile, withEntity: clearFile },
);
db.close();
rmSync(folder, { recursive: true });

const DATABASE = 'spike_purge_entity';
const connect = async (url) => {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  return client;
};
const admin = await connect(ADMIN_URL);
await admin.query(`DROP DATABASE IF EXISTS ${DATABASE}`);
await admin.query(`CREATE DATABASE ${DATABASE}`);
const url = new URL(ADMIN_URL);
url.pathname = `/${DATABASE}`;
const client = await connect(url.toString());
await client.query('CREATE EXTENSION vector');
for (const sql of [...migrations('migrations-postgres/'), read(new URL('draft-postgres.sql', import.meta.url))])
  await client.query(sql);
await client.query('ANALYZE');
/** The tables and indexes whose files hold the name, as in spikes/purge-postgres, without the write-ahead log. */
async function findInDatabase() {
  await client.query('CHECKPOINT');
  const { rows } = await client.query(
    `WITH here AS (SELECT oid FROM pg_database WHERE datname = current_database()),
     data AS (SELECT 'base/' || here.oid || '/' || name AS path, split_part(split_part(name, '.', 1), '_', 1) AS node
              FROM here, pg_ls_dir('base/' || here.oid) AS name WHERE name ~ '^[0-9]')
     SELECT DISTINCT coalesce((SELECT c.relname FROM pg_class c WHERE pg_relation_filenode(c.oid)::text = data.node LIMIT 1),
                              'a file of no table') AS place
     FROM data CROSS JOIN unnest($1::bytea[]) AS form
     WHERE position(form IN coalesce(pg_read_binary_file(path, true), ''::bytea)) > 0 ORDER BY 1`,
    [FORMS],
  );
  return rows.map((row) => row.place);
}
const rewrite = async (tables) => {
  for (const table of tables) await client.query(`VACUUM (FULL) ${table}`);
  for (const table of tables) await client.query(`ANALYZE ${table}`);
  await client.query('VACUUM (FULL) pg_statistic');
};
const TODAY = ['source', 'fact', 'proposed_change', 'fact_embedding'];
await runSteps(
  `PostgreSQL ${(await client.query('SHOW server_version')).rows[0].server_version}`,
  async (sql) => client.query(sql),
  findInDatabase,
  { today: () => rewrite(TODAY), withEntity: () => rewrite([...TODAY, 'entity']) },
);
await client.end();
await admin.query(`DROP DATABASE ${DATABASE}`);
await admin.end();
