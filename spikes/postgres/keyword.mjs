// Throwaway timing for EPIC-18, FL-131: the Postgres keyword lane's query, as the store writes it,
// with two rankings, on the benchmark's five questions. Not the implementation. It needs a schema
// that the benchmark's own generator loaded through the store, such as the one `profile-recall.ts`
// keeps, named as its argument. Run from this folder, after `npm ci`:
//   PGUSER=... PGPASSWORD=... KRONOMIND_TEST_POSTGRES_URL=postgres://127.0.0.1:5433/db node keyword.mjs <schema>
import pg from 'pg';

const url = process.env.KRONOMIND_TEST_POSTGRES_URL;
const schema = process.argv[2];
if (!url || !schema) {
  console.error('Set KRONOMIND_TEST_POSTGRES_URL, and name a schema the benchmark generator loaded.');
  process.exit(2);
}
const QUESTIONS = [
  'Which conventions does repo-12 follow?',
  'Who uses squash merges and semantic versioning?',
  'What does the team do about release trains and canary deploys?',
  'Which repositories follow trunk based development?',
  'How are feature flags and rollbacks handled?',
];
const RUNS = 3;
/** The terms of a question, as the store splits them (buildKeywordQuery's splitKeywordTerms). */
const termsOf = (question) => question.split(/\s+/u).filter((term) => /[\p{L}\p{N}]/u.test(term));

const client = new pg.Client({ connectionString: url, options: `-c search_path=${schema},public` });
await client.connect();

const QUERY = `WITH q AS (
     SELECT string_agg(phraseto_tsquery('simple', term)::text, ' | ')::tsquery AS query
     FROM unnest($1::text[]) AS term
     WHERE numnode(phraseto_tsquery('simple', term)) > 0)`;
// The store's filters: the namespace, the whole time predicate, the archive filter and the access
// predicate with no caller, before the limit of 50; then the columns of the facts it keeps.
const lane = (rank) => `${QUERY}
   , chosen AS MATERIALIZED (
     SELECT f.id, f.seq, ${rank} AS rank FROM fact f, q
     WHERE f.statement_tsv @@ q.query AND f.namespace = 'bench:benchmark'
       AND f.created_at <= $2 AND (f.invalidated_at IS NULL OR f.invalidated_at > $2)
       AND (f.valid_from IS NULL OR f.valid_from <= $2) AND (f.valid_to IS NULL OR f.valid_to > $2)
       AND NOT EXISTS (SELECT 1 FROM fact_archive a WHERE a.fact_id = f.id AND a.unarchived_at IS NULL)
       AND ($3::text[] IS NULL OR EXISTS (SELECT 1 FROM fact_source fs JOIN source s ON s.id = fs.source_id
            WHERE fs.fact_id = f.id AND (s.access_label IS NULL OR s.access_label = ANY ($3::text[]))))
     ORDER BY rank DESC, f.seq DESC LIMIT 50)
   SELECT f.* FROM chosen JOIN fact f ON f.id = chosen.id ORDER BY chosen.rank DESC, chosen.seq DESC`;

try {
  for (const question of QUESTIONS) {
    const matched = await client.query(
      `${QUERY} SELECT count(*)::int AS n FROM fact f, q WHERE f.statement_tsv @@ q.query`,
      [termsOf(question)],
    );
    console.log(`${String(matched.rows[0].n).padStart(6)} facts match: ${question}`);
  }
  for (const [name, rank] of [
    ['ts_rank_cd', 'ts_rank_cd(f.statement_tsv, q.query)'],
    ['ts_rank', 'ts_rank(f.statement_tsv, q.query)'],
  ]) {
    const runs = [];
    for (let run = 0; run < RUNS; run += 1) {
      const times = [];
      for (const question of QUESTIONS) {
        const started = performance.now();
        await client.query(lane(rank), [termsOf(question), '2026-06-01T00:00:00.000Z', null]);
        times.push((performance.now() - started).toFixed(0));
      }
      runs.push(times.join(' '));
    }
    console.log(`${name.padEnd(11)} ${runs.join(' | ')}`);
  }
} finally {
  await client.end();
}
