// Applies the SQL files in db/migrations to the database, in order, once each.
//   DATABASE_URL=postgres://... npm run migrate
import { readdirSync, readFileSync } from 'node:fs';
import pg from 'pg';
const { DATABASE_URL } = process.env;
if (!DATABASE_URL) { console.error('Set DATABASE_URL.'); process.exit(1); }
const dir = new URL('../db/migrations/', import.meta.url);
const files = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
const db = new pg.Client({ connectionString: DATABASE_URL }); await db.connect();
await db.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
const done = new Set((await db.query('SELECT name FROM schema_migrations')).rows.map((r) => r.name));
let n = 0;
for (const f of files) {
  if (done.has(f)) continue;
  console.log('Applying', f);
  try {
    await db.query('BEGIN');
    await db.query(readFileSync(new URL(f, dir), 'utf8'));
    await db.query('INSERT INTO schema_migrations (name) VALUES ($1)', [f]);
    await db.query('COMMIT'); n++;
  } catch (e) { await db.query('ROLLBACK'); console.error('Failed on', f + ':', e.message); await db.end(); process.exit(1); }
}
console.log(n ? `Done: ${n} migration(s) applied.` : 'Database is up to date.');
await db.end();
