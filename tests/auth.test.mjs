import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { setSql, sql } from '../server/db.ts';
import { handle } from '../server/handlers.ts';
import { hashPassword, sha256 } from '../server/auth.ts';

const db = new PGlite();
before(async () => {
  await db.exec(readFileSync(new URL('../netlify/database/migrations/0001_init.sql', import.meta.url), 'utf8'));
  setSql(async (s, ...v) => (await db.sql(s, ...v)).rows);
});
const call = (method, path, body, cookie) => handle(new Request('https://x.test' + path, {
  method, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
  body: body ? JSON.stringify(body) : undefined }));
const cookieOf = (r) => (r.headers.get('set-cookie') ?? '').split(';')[0];

async function mkInvite(kind, { name = 'Bara Test', lang = 'ar', hoursLeft = 24, userId = null } = {}) {
  const c = await sql`INSERT INTO clients (name, lang, user_id) VALUES (${name}, ${lang}, ${userId}) RETURNING id`;
  const token = 'tok-' + Math.random().toString(36).slice(2);
  await sql`INSERT INTO invites (client_id, kind, token_hash, expires_at)
            VALUES (${c[0].id}, ${kind}, ${sha256(token)}, now() + ${hoursLeft + ' hours'}::interval)`;
  return { token, clientId: c[0].id };
}

test('coach logs in, username is case-insensitive, wrong password is generic', async () => {
  await sql`INSERT INTO users (role, username, password_hash, lang) VALUES ('coach','hasan',${await hashPassword('correct horse')},'ar')`;
  const bad = await call('POST', '/api/auth/login', { username: 'hasan', password: 'nope', as: 'coach' });
  assert.equal(bad.status, 401);
  const noUser = await call('POST', '/api/auth/login', { username: 'ghost', password: 'nope' });
  assert.equal(noUser.status, 401);
  assert.deepEqual(await bad.json(), await noUser.json()); // does not reveal which part was wrong
  const ok = await call('POST', '/api/auth/login', { username: ' HASAN ', password: 'correct horse', as: 'coach' });
  assert.equal(ok.status, 200);
  assert.equal((await ok.json()).role, 'coach');
  const cookie = cookieOf(ok);
  assert.match(ok.headers.get('set-cookie'), /HttpOnly/);
  assert.match(ok.headers.get('set-cookie'), /Max-Age=31536000/);
  const me = await call('GET', '/api/auth/me', null, cookie);
  assert.equal((await me.json()).role, 'coach');
});

test('no lockout: many failures still allow the right password', async () => {
  for (let i = 0; i < 8; i++) await call('POST', '/api/auth/login', { username: 'hasan', password: 'wrong' + i, as: 'coach' });
  const ok = await call('POST', '/api/auth/login', { username: 'hasan', password: 'correct horse', as: 'coach' });
  assert.equal(ok.status, 200);
});

test('setup link creates the client account once', async () => {
  const { token } = await mkInvite('setup', { name: 'Bara Setup', lang: 'en' });
  const info = await (await call('GET', '/api/invite/' + token)).json();
  assert.deepEqual([info.state, info.kind, info.name, info.lang], ['valid', 'setup', 'Bara Setup', 'en']);
  assert.equal((await call('POST', `/api/invite/${token}/accept`, { username: 'x', password: 'longenough1' })).status, 400); // username too short
  assert.equal((await call('POST', `/api/invite/${token}/accept`, { username: 'bara1', password: 'short' })).status, 400);
  assert.equal((await call('POST', `/api/invite/${token}/accept`, { username: 'HASAN', password: 'longenough1' })).status, 409); // taken, case-insensitive
  const ok = await call('POST', `/api/invite/${token}/accept`, { username: 'Bara1', password: 'longenough1' });
  assert.equal(ok.status, 200);
  const body = await ok.json();
  assert.deepEqual([body.role, body.lang], ['client', 'en']);
  const me = await (await call('GET', '/api/auth/me', null, cookieOf(ok))).json();
  assert.equal(me.username, 'bara1');
  // the link is spent
  assert.equal((await (await call('GET', '/api/invite/' + token)).json()).state, 'used');
  assert.equal((await call('POST', `/api/invite/${token}/accept`, { username: 'bara2', password: 'longenough1' })).status, 410);
  // and the client can now log in
  assert.equal((await call('POST', '/api/auth/login', { username: 'bara1', password: 'longenough1' })).status, 200);
});

test('expired and unknown links are rejected', async () => {
  const { token } = await mkInvite('setup', { hoursLeft: -1 });
  assert.equal((await (await call('GET', '/api/invite/' + token)).json()).state, 'expired');
  assert.equal((await call('POST', `/api/invite/${token}/accept`, { username: 'late1', password: 'longenough1' })).status, 410);
  assert.equal((await (await call('GET', '/api/invite/nope')).json()).state, 'unknown');
});

test('reset link changes the password and signs out old sessions', async () => {
  const u = await sql`INSERT INTO users (role, username, password_hash) VALUES ('client','reseter',${await hashPassword('oldpassword1')}) RETURNING id`;
  const old = await call('POST', '/api/auth/login', { username: 'reseter', password: 'oldpassword1' });
  const oldCookie = cookieOf(old);
  const { token } = await mkInvite('reset', { userId: u[0].id });
  const info = await (await call('GET', '/api/invite/' + token)).json();
  assert.equal(info.kind, 'reset'); assert.equal(info.username, 'reseter');
  assert.equal((await call('POST', `/api/invite/${token}/accept`, { password: 'brandnewpass1' })).status, 200);
  assert.equal((await call('POST', '/api/auth/login', { username: 'reseter', password: 'oldpassword1' })).status, 401);
  assert.equal((await call('POST', '/api/auth/login', { username: 'reseter', password: 'brandnewpass1' })).status, 200);
  assert.equal((await call('GET', '/api/auth/me', null, oldCookie)).status, 401); // old session is gone
});

test('logout ends the session; non-JSON posts are refused', async () => {
  const ok = await call('POST', '/api/auth/login', { username: 'hasan', password: 'correct horse', as: 'coach' });
  const cookie = cookieOf(ok);
  await call('POST', '/api/auth/logout', {}, cookie);
  assert.equal((await call('GET', '/api/auth/me', null, cookie)).status, 401);
  const r = await handle(new Request('https://x.test/api/auth/login', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: 'x' }));
  assert.equal(r.status, 415);
});

test('the two login screens never admit the other kind of account', async () => {
  await sql`INSERT INTO users (role, username, password_hash) VALUES ('client','traineeone',${await hashPassword('traineepass1')})`;
  const coachOnClient = await call('POST', '/api/auth/login', { username: 'hasan', password: 'correct horse', as: 'client' });
  const coachDefault = await call('POST', '/api/auth/login', { username: 'hasan', password: 'correct horse' }); // no portal = client portal
  const clientOnCoach = await call('POST', '/api/auth/login', { username: 'traineeone', password: 'traineepass1', as: 'coach' });
  const wrongPw = await call('POST', '/api/auth/login', { username: 'traineeone', password: 'nope', as: 'client' });
  for (const r of [coachOnClient, coachDefault, clientOnCoach]) assert.equal(r.status, 401);
  assert.equal(coachOnClient.headers.get('set-cookie'), null);
  assert.deepEqual(await clientOnCoach.json(), await wrongPw.json()); // indistinguishable from a wrong password
  assert.equal((await call('POST', '/api/auth/login', { username: 'traineeone', password: 'traineepass1', as: 'client' })).status, 200);
});
