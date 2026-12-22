import pg from 'pg';
const schema = process.argv[2];
const c = new pg.Client({ connectionString: process.env.U, options: `-c search_path=${schema},public` });
await c.connect();
const Q = ['Which conventions does repo-12 follow?', 'Who uses squash merges and semantic versioning?', 'What does the team do about release trains and canary deploys?', 'Which repositories follow trunk based development?', 'How are feature flags and rollbacks handled?'];
const terms = (q) => q.split(/\s+/).filter((t) => /[\p{L}\p{N}]/u.test(t));
const count = await c.query("SELECT count(*)::int n FROM fact"); console.log('facts', count.rows[0].n);
const variants = {
  rank_cd: "ts_rank_cd(f.statement_tsv, q.query)",
  rank: "ts_rank(f.statement_tsv, q.query)",
};
for (const [name, rank] of Object.entries(variants)) {
  const sql = `WITH q AS (SELECT string_agg(phraseto_tsquery('simple', term)::text, ' | ')::tsquery AS query FROM unnest($1::text[]) AS term WHERE numnode(phraseto_tsquery('simple', term)) > 0)
   SELECT f.id FROM fact f, q WHERE f.statement_tsv @@ q.query AND f.namespace = 'bench:benchmark' AND f.invalidated_at IS NULL ORDER BY ${rank} DESC, f.seq DESC LIMIT 50`;
  const out = [];
  for (const question of Q) { let best = 1e9; for (let i = 0; i < 3; i++) { const s = performance.now(); await c.query(sql, [terms(question)]); best = Math.min(best, performance.now() - s); } out.push(best.toFixed(0)); }
  console.log(name.padEnd(10), out.join(' '));
}
for (const question of Q) {
  const m = await c.query(`WITH q AS (SELECT string_agg(phraseto_tsquery('simple', term)::text, ' | ')::tsquery AS query FROM unnest($1::text[]) AS term) SELECT count(*)::int n FROM fact f, q WHERE f.statement_tsv @@ q.query`, [terms(question)]);
  const e = await c.query(`SELECT count(*)::int n FROM fact f WHERE to_tsvector('english', f.statement) @@ plainto_tsquery('english', $1) OR true AND false`, [question]);
  console.log('matches', m.rows[0].n, question);
}
const sample = await c.query("SELECT statement FROM fact LIMIT 3"); console.log(sample.rows.map((r) => r.statement));
await c.end();
