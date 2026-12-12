import { sql } from './db.ts';
import { coachRoutes } from './coach.ts';
import { clientRoutes } from './client.ts';
import { currentUser } from './session.ts';
import { hashPassword, verifyPassword, DUMMY_HASH, newToken, sha256, sessionCookie, readCookie, SESSION_DAYS } from './auth.ts';

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

const USERNAME_RE = /^[a-z0-9._-]{3,30}$/;
export const normUsername = (u: unknown) => String(u ?? '').trim().toLowerCase();

async function startSession(userId: string) {
  const token = newToken();
  await sql`INSERT INTO sessions (token_hash, user_id, expires_at)
            VALUES (${sha256(token)}, ${userId}, now() + ${SESSION_DAYS + ' days'}::interval)`;
  return sessionCookie(token);
}


async function login(body: any) {
  const username = normUsername(body.username);
  const password = String(body.password ?? '');
  // Each login screen only accepts its own kind of account: the coach screen never admits a trainee and
  // the trainee screen never admits the coach. A mismatch looks exactly like a wrong password.
  const portal = body.as === 'coach' ? 'coach' : 'client';
  const rows = username ? await sql`SELECT id, role, lang, password_hash FROM users WHERE lower(username) = ${username}` : [];
  const user = rows[0];
  const ok = await verifyPassword(password, user?.password_hash ?? DUMMY_HASH);
  if (!user || !ok || user.role !== portal) return json({ error: 'bad_credentials' }, 401);
  const cookie = await startSession(user.id);
  return json({ role: user.role, lang: user.lang }, 200, { 'set-cookie': cookie });
}

async function loadInvite(token: string) {
  const rows = await sql`SELECT i.id, i.kind, i.expires_at, i.used_at, i.client_id, c.name, c.lang, c.user_id,
                                (i.expires_at <= now()) AS expired, u.username
                         FROM invites i JOIN clients c ON c.id = i.client_id LEFT JOIN users u ON u.id = c.user_id
                         WHERE i.token_hash = ${sha256(token)}`;
  return rows[0] ?? null;
}
const inviteState = (i: any) => !i ? 'unknown' : i.used_at ? 'used' : i.expired ? 'expired' : 'valid';

async function inviteInfo(token: string) {
  const i = await loadInvite(token);
  const state = inviteState(i);
  if (state !== 'valid') return json({ state });
  return json({ state, kind: i.kind, name: i.name, lang: i.lang, username: i.kind === 'reset' ? i.username : null });
}

async function acceptInvite(token: string, body: any) {
  const i = await loadInvite(token);
  const state = inviteState(i);
  if (state !== 'valid') return json({ error: 'invite_' + state }, 410);
  const password = String(body.password ?? '');
  if (password.length < 8) return json({ error: 'password_short' }, 400);

  let userId: string;
  if (i.kind === 'setup') {
    const username = normUsername(body.username);
    if (!USERNAME_RE.test(username)) return json({ error: 'username_invalid' }, 400);
    const taken = await sql`SELECT 1 FROM users WHERE lower(username) = ${username}`;
    if (taken.length) return json({ error: 'username_taken' }, 409);
    const hash = await hashPassword(password);
    const claimed = await sql`UPDATE invites SET used_at = now() WHERE id = ${i.id} AND used_at IS NULL RETURNING id`;
    if (!claimed.length) return json({ error: 'invite_used' }, 410);
    const created = await sql`INSERT INTO users (role, username, password_hash, lang) VALUES ('client', ${username}, ${hash}, ${i.lang}) RETURNING id`;
    userId = created[0].id;
    await sql`UPDATE clients SET user_id = ${userId} WHERE id = ${i.client_id}`;
  } else {
    if (!i.user_id) return json({ error: 'invite_unknown' }, 410);
    const hash = await hashPassword(password);
    const claimed = await sql`UPDATE invites SET used_at = now() WHERE id = ${i.id} AND used_at IS NULL RETURNING id`;
    if (!claimed.length) return json({ error: 'invite_used' }, 410);
    userId = i.user_id;
    await sql`UPDATE users SET password_hash = ${hash} WHERE id = ${userId}`;
    await sql`DELETE FROM sessions WHERE user_id = ${userId}`; // old password and old sessions stop working
  }
  const cookie = await startSession(userId);
  return json({ role: 'client', lang: i.lang }, 200, { 'set-cookie': cookie });
}

export async function handle(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const path = url.pathname.replace(/\/+$/, '');
  const m = req.method;
  if (m === 'POST' && !(req.headers.get('content-type') ?? '').includes('application/json'))
    return json({ error: 'bad_request' }, 415);
  const body = m === 'POST' ? await req.json().catch(() => ({})) : {};

  if (m === 'POST' && path === '/api/auth/login') return login(body);
  if (m === 'POST' && path === '/api/auth/logout') {
    const t = readCookie(req, 'sid');
    if (t) await sql`DELETE FROM sessions WHERE token_hash = ${sha256(t)}`;
    return json({ ok: true }, 200, { 'set-cookie': sessionCookie('', 0) });
  }
  if (m === 'GET' && path === '/api/auth/me') {
    const u = await currentUser(req);
    return u ? json({ role: u.role, lang: u.lang, username: u.username }) : json({ error: 'unauthenticated' }, 401);
  }
  const inv = path.match(/^\/api\/invite\/([^/]+)(\/accept)?$/);
  if (inv && m === 'GET' && !inv[2]) return inviteInfo(inv[1]);
  if (inv && m === 'POST' && inv[2]) return acceptInvite(inv[1], body);
  if (path.startsWith('/api/coach/')) { const r = await coachRoutes(req, path, body); if (r) return r; }
  if (path.startsWith('/api/client/')) { const r = await clientRoutes(req, path, body); if (r) return r; }
  return json({ error: 'not_found' }, 404);
}
