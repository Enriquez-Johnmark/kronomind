// Throwaway timing for EPIC-18, FL-131: the Postgres vector lane's query shape on 100,000 invented
// rows, with each option that could bring recall within REQ-35's budget. Not the implementation.
// Run from this folder, after `npm ci`, with a database the spike may write to; it makes one schema
// and drops it at the end:
//   PGUSER=... PGPASSWORD=... KRONOMIND_TEST_POSTGRES_URL=postgres://127.0.0.1:5433/db node recall.mjs
import pg from 'pg';

const url = process.env.KRONOMIND_TEST_POSTGRES_URL;
if (!url) {
  console.error('Set KRONOMIND_TEST_POSTGRES_URL to a database the spike may write to.');
  process.exit(2);
}
const SIZE = Number(process.env.SPIKE_SIZE ?? 100000);
const DIMENSIONS = 384;
const QUERIES = 30;
const RUNS = 3;
const LIMIT = 50;
const schema = `spike_recall_${process.pid}`;

// A real schema, not temporary tables: Postgres never scans a temporary table in parallel.
const client = new pg.Client({ connectionString: url, options: `-c search_path=${schema},public` });
await client.connect();
await client.query(`CREATE SCHEMA ${schema}`);

try {
  console.log(`Building ${SIZE} rows of ${DIMENSIONS} dimensions in ${schema}...`);
  const built = Date.now();
  await client.query(`
    CREATE TABLE fact (id text PRIMARY KEY, seq bigint GENERATED ALWAYS AS IDENTITY, namespace text NOT NULL,
      created_at timestamptz NOT NULL, invalidated_at timestamptz, valid_from timestamptz, valid_to timestamptz);
    CREATE TABLE source (id text PRIMARY KEY, access_label text);
    CREATE TABLE fact_source (fact_id text, source_id text, PRIMARY KEY (fact_id, source_id));
    CREATE TABLE fact_archive (fact_id text, unarchived_at timestamptz);
    CREATE TABLE fact_embedding (fact_id text PRIMARY KEY, embedding vector NOT NULL, embedding_half halfvec(${DIMENSIONS}));
    INSERT INTO source VALUES ('s-1', NULL);
    -- One fact in ten is no longer believed, so the time filter leaves some out.
    INSERT INTO fact (id, namespace, created_at, invalidated_at)
      SELECT 'f' || g, 'bench:spike', '2026-01-01', CASE WHEN g % 10 = 0 THEN '2026-03-01'::timestamptz END
      FROM generate_series(1, ${SIZE}) g;
    INSERT INTO fact_source SELECT id, 's-1' FROM fact;
    -- Random vectors of length 1, as the embedder's are: the subquery runs once per row.
    INSERT INTO fact_embedding (fact_id, embedding)
      SELECT 'f' || g, (SELECT l2_normalize(array_agg(random() - 0.5)::vector) FROM generate_series(1, ${DIMENSIONS}) d WHERE g > 0)
      FROM generate_series(1, ${SIZE}) g;
    UPDATE fact_embedding SET embedding_half = embedding::halfvec(${DIMENSIONS});
    ANALYZE;`);
  console.log(`Built in ${((Date.now() - built) / 1000).toFixed(1)} s.`);
  const questions = (
    await client.query(
      `SELECT (SELECT l2_normalize(array_agg(random() - 0.5)::vector) FROM generate_series(1, ${DIMENSIONS}) d WHERE q > 0)::text AS v
       FROM generate_series(1, ${QUERIES}) q`,
    )
  ).rows.map((row) => row.v);

  // The lane's filters as the store writes them: the time predicate, the archive filter and the
  // access predicate, with no caller.
  const FILTERS = `f.namespace = $1
    AND f.created_at <= $3 AND (f.invalidated_at IS NULL OR f.invalidated_at > $3)
    AND (f.valid_from IS NULL OR f.valid_from <= $3) AND (f.valid_to IS NULL OR f.valid_to > $3)
    AND (NOT $4::boolean OR NOT EXISTS (SELECT 1 FROM fact_archive a WHERE a.fact_id = f.id AND a.unarchived_at IS NULL))
    AND ($5::text[] IS NULL OR EXISTS (SELECT 1 FROM fact_source fs JOIN source s ON s.id = fs.source_id
         WHERE fs.fact_id = f.id AND (s.access_label IS NULL OR s.access_label = ANY ($5::text[]))))`;
  const lane = (order) =>
    `SELECT f.id FROM fact f JOIN fact_embedding e ON e.fact_id = f.id WHERE ${FILTERS} ORDER BY ${order} LIMIT ${LIMIT}`;
  const values = (question) => ['bench:spike', question, '2026-06-01T00:00:00.000Z', true, null];

  let statementCount = 0;
  /** Times one query shape: p50 and p95 over every question, for each of three runs. */
  async function time(label, sql, settings = []) {
    statementCount += 1;
    const name = `spike_${statementCount}`;
    const runs = [];
    let ids = [];
    for (let run = 0; run < RUNS; run += 1) {
      await client.query('BEGIN');
      for (const setting of settings) await client.query(`SET LOCAL ${setting}`);
      const durations = [];
      const found = [];
      for (const question of questions) {
        const started = performance.now();
        const result = await client.query({ name, text: sql, values: values(question) });
        durations.push(performance.now() - started);
        found.push(result.rows.map((row) => row.id));
      }
      await client.query('COMMIT');
      durations.sort((a, b) => a - b);
      runs.push([durations[Math.floor(QUERIES * 0.5)], durations[Math.ceil(QUERIES * 0.95) - 1]]);
      ids = found;
    }
    const text = runs.map(([p50, p95]) => `p50 ${p50.toFixed(1)} p95 ${p95.toFixed(1)}`).join(' | ');
    console.log(`${label.padEnd(58)} ${text}`);
    return ids;
  }

  const exact = await time('exact cosine, tie broken by seq (the store today)', lane('e.embedding <=> $2::vector, f.seq'));
  await time('exact cosine, no workers', lane('e.embedding <=> $2::vector, f.seq'), ['max_parallel_workers_per_gather = 0']);
  await time('exact cosine, 4 workers', lane('e.embedding <=> $2::vector, f.seq'), ['max_parallel_workers_per_gather = 4']);
  const innerProduct = await time('exact inner product, tie broken by seq', lane('e.embedding <#> $2::vector, f.seq'));
  await time('exact inner product, 4 workers', lane('e.embedding <#> $2::vector, f.seq'), ['max_parallel_workers_per_gather = 4']);
  await time(
    'exact inner product on halfvec, tie broken by seq',
    lane(`e.embedding_half <#> $2::vector::halfvec(${DIMENSIONS}), f.seq`),
  );
  const same = exact.every((ids, index) => JSON.stringify(ids) === JSON.stringify(innerProduct[index]));
  console.log(`Inner product ranks as cosine does, on all ${QUERIES} questions: ${same}`);

  // An approximate index on the vectors, which needs a size: an index on the cast column.
  const indexed = Date.now();
  await client.query(`CREATE INDEX ON fact_embedding USING hnsw ((embedding::vector(${DIMENSIONS})) vector_ip_ops)`);
  console.log(`HNSW index built in ${((Date.now() - indexed) / 1000).toFixed(1)} s.`);
  const hnswLane = lane(`e.embedding::vector(${DIMENSIONS}) <#> $2::vector(${DIMENSIONS})`);
  const plan = await client.query({
    text: `EXPLAIN ${hnswLane}`,
    values: values(questions[0]),
  });
  console.log(`HNSW plan uses the index: ${plan.rows.some((row) => /hnsw|Index Scan using/i.test(row['QUERY PLAN']))}`);
  for (const [label, settings] of [
    ['HNSW, iterative strict_order, ef_search 40', ['hnsw.iterative_scan = strict_order']],
    ['HNSW, iterative strict_order, ef_search 100', ['hnsw.iterative_scan = strict_order', 'hnsw.ef_search = 100']],
    ['HNSW, iterative relaxed_order, ef_search 100', ['hnsw.iterative_scan = relaxed_order', 'hnsw.ef_search = 100']],
  ]) {
    const approximate = await time(label, hnswLane, settings);
    const recall =
      approximate.reduce((sum, ids, index) => sum + ids.filter((id) => exact[index].includes(id)).length, 0) /
      (QUERIES * LIMIT);
    const full = approximate.every((ids) => ids.length === LIMIT);
    console.log(`  of the exact nearest ${LIMIT}: ${(recall * 100).toFixed(1)}%; every answer has ${LIMIT}: ${full}`);
  }
} finally {
  await client.query(`DROP SCHEMA ${schema} CASCADE`);
  await client.end();
}
