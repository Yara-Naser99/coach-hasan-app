// Creates (or resets) coach Hasan's account. Run once against the database:
//   COACH_USERNAME=hasan COACH_PASSWORD='...' DATABASE_URL=postgres://... node scripts/seed-coach.mjs
import { scrypt, randomBytes } from 'node:crypto';
import { promisify } from 'node:util';
import pg from 'pg';
const { COACH_USERNAME, COACH_PASSWORD, DATABASE_URL } = process.env;
if (!COACH_USERNAME || !COACH_PASSWORD || !DATABASE_URL || COACH_PASSWORD.length < 8) {
  console.error('Set COACH_USERNAME, COACH_PASSWORD (8+ chars) and DATABASE_URL.'); process.exit(1);
}
const salt = randomBytes(16);
const key = await promisify(scrypt)(COACH_PASSWORD, salt, 64);
const hash = `scrypt$${salt.toString('base64')}$${key.toString('base64')}`;
const db = new pg.Client({ connectionString: DATABASE_URL }); await db.connect();
const u = COACH_USERNAME.trim().toLowerCase();
await db.query(
  `INSERT INTO users (role, username, password_hash, lang) VALUES ('coach', $1, $2, 'ar')
   ON CONFLICT (lower(username)) DO UPDATE SET password_hash = EXCLUDED.password_hash`, [u, hash]);
await db.query(`DELETE FROM sessions WHERE user_id = (SELECT id FROM users WHERE lower(username) = $1)`, [u]);
console.log('Coach account ready:', u); await db.end();
