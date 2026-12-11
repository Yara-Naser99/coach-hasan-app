import { sql } from './db.ts';
import { sha256, readCookie } from './auth.ts';

export async function currentUser(req: Request) {
  const t = readCookie(req, 'sid');
  if (!t) return null;
  const rows = await sql`SELECT u.id, u.role, u.username, u.lang FROM sessions s JOIN users u ON u.id = s.user_id
                         WHERE s.token_hash = ${sha256(t)} AND s.expires_at > now()`;
  return rows[0] ?? null;
}
