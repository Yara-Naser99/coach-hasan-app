// Adds the starting gyms and package type. Safe to run again: anything that already exists (same name) is skipped.
//   DATABASE_URL='postgres://...' npm run seed:setup
import pg from 'pg';
const { DATABASE_URL } = process.env;
if (!DATABASE_URL) { console.error('Set DATABASE_URL.'); process.exit(1); }
const db = new pg.Client({ connectionString: DATABASE_URL }); await db.connect();
for (const name of ['Prime', 'Fitness Factory']) {
  const r = await db.query(`INSERT INTO gyms (name) SELECT $1::text WHERE NOT EXISTS (SELECT 1 FROM gyms WHERE lower(name) = lower($1))`, [name]);
  console.log(r.rowCount ? 'Added gym:' : 'Gym exists:', name);
}
for (const [name, classes, price] of [['12-class package', 12, 120000]]) {
  const r = await db.query(`INSERT INTO package_types (name, classes, price_minor) SELECT $1::text, $2::int, $3::int WHERE NOT EXISTS (SELECT 1 FROM package_types WHERE lower(name) = lower($1))`, [name, classes, price]);
  console.log(r.rowCount ? 'Added package type:' : 'Package type exists:', name);
}
await db.end();
