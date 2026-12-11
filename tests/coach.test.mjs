import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { setSql, sql } from '../server/db.ts';
import { handle } from '../server/handlers.ts';
import { seedDemo, DEMO_COACH, DEMO_TRAINEE_PASSWORD } from '../server/demo.ts';

const db = new PGlite();
let coach, trainee, gyms, ids = {};
const call = (method, path, body, cookie) => handle(new Request('https://x.test' + path, {
  method, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined }));
const cookieOf = (r) => (r.headers.get('set-cookie') ?? '').split(';')[0];
const get = async (path, cookie = coach) => (await call('GET', path, null, cookie)).json();

before(async () => {
  for (const f of ['0001_init.sql', '0002_settings.sql', '0003_no_package_expiry.sql']) await db.exec(readFileSync(new URL('../netlify/database/migrations/' + f, import.meta.url), 'utf8'));
  setSql(async (s, ...v) => (await db.sql(s, ...v)).rows);
  await seedDemo(sql);
  coach = cookieOf(await call('POST', '/api/auth/login', { ...DEMO_COACH, as: 'coach' }));
  trainee = cookieOf(await call('POST', '/api/auth/login', { username: 'bara', password: DEMO_TRAINEE_PASSWORD, as: 'client' }));
  gyms = (await get('/api/coach/settings')).gyms;
});

test('coach endpoints refuse trainees and signed-out visitors', async () => {
  for (const c of [trainee, undefined]) {
    assert.equal((await call('GET', '/api/coach/clients', null, c)).status, 403);
    assert.equal((await call('POST', '/api/coach/gyms', { name: 'X' }, c)).status, 403);
    assert.equal((await call('GET', '/api/coach/settings', null, c)).status, 403);
  }
});

test('client list shows classes left, owed and membership days like the wireframe', async () => {
  const list = await get('/api/coach/clients');
  assert.equal(list.length, 6);
  const bara = list.find((c) => c.name.startsWith('Bara'));
  assert.deepEqual([bara.gym_name, bara.classes_left, bara.classes_total, bara.owed_minor, bara.membership_days_left], ['Prime', 7, 12, 30000, 9]);
  const tariq = list.find((c) => c.name === 'طارق عواودة');
  assert.deepEqual([tariq.classes_left, tariq.owed_minor, tariq.membership_days_left], [10, 0, 24]);
  assert.equal(list.find((c) => c.name === 'أبي شرار').owed_minor, 60000);
  const ff = await get('/api/coach/clients?gym=' + gyms.find((g) => g.name === 'Fitness Factory').id);
  assert.equal(ff.length, 3);
  assert.equal((await get('/api/coach/clients?q=yusuf')).length, 1);
  assert.equal((await get('/api/coach/clients?q=970591000005')).length, 1);
});

test('client page returns package, payments, membership and classes', async () => {
  const list = await get('/api/coach/clients');
  const id = list.find((c) => c.name.startsWith('Bara')).id;
  const c = await get('/api/coach/clients/' + id);
  assert.deepEqual(c.payments.map((p) => p.amount_minor), [60000, 30000]);
  assert.equal(c.package_name, '12-class package');
  assert.equal(c.membership_kind, 'monthly');
  assert.equal(c.has_login, true); assert.equal(c.username, 'bara');
  assert.deepEqual(c.classes.map((x) => x.status).filter((s) => s !== 'completed').sort(), ['pending', 'scheduled']);
});

test('add client creates package, payment, membership, history and a one-time setup link', async () => {
  const types = (await get('/api/coach/settings')).package_types;
  const body = { name: 'Test Trainee', phone: '+970 59 123 4567', lang: 'en', gym_id: gyms[0].id, package_type_id: types[0].id,
    currency: 'ILS', price_minor: 120000, first_payment_minor: 60000, membership_starts: '2026-12-01', membership_ends: '2027-01-01' };
  const r = await call('POST', '/api/coach/clients', body, coach);
  assert.equal(r.status, 201);
  const { id, invite_path } = await r.json();
  assert.match(invite_path, /^\/setup\/[\w-]{20,}$/);
  const c = await get('/api/coach/clients/' + id);
  assert.deepEqual([c.phone, c.classes_total, c.price_minor, c.paid_minor, c.owed_minor, c.classes_left, c.membership_ends, c.has_login],
    ['970591234567', 12, 120000, 60000, 60000, 12, '2027-01-01', false]);
  // the link works for first setup
  const token = invite_path.split('/').pop();
  const info = await (await call('GET', '/api/invite/' + token)).json();
  assert.deepEqual([info.state, info.name, info.lang], ['valid', 'Test Trainee', 'en']);
  ids.newClient = id; ids.setupToken = token;
});

test('add client rejects bad input and leaves nothing behind', async () => {
  const types = (await get('/api/coach/settings')).package_types;
  const ok = { name: 'Bad', phone: '970591234568', lang: 'ar', gym_id: gyms[0].id, package_type_id: types[0].id, currency: 'USD',
    price_minor: 100000, first_payment_minor: 0, membership_starts: '2026-12-01', membership_ends: '2027-01-01' };
  const before = (await get('/api/coach/clients')).length;
  for (const [patch, err] of [[{ name: ' ' }, 'name_required'], [{ phone: '12' }, 'phone_invalid'], [{ first_payment_minor: 200000 }, 'payment_exceeds_price'],
    [{ membership_ends: '2026-11-01' }, 'dates_invalid'], [{ membership_starts: '2026-02-30' }, 'dates_invalid'], [{ currency: 'EUR' }, 'currency_invalid'],
    [{ gym_id: 'nope' }, 'choice_required'], [{ gym_id: '00000000-0000-0000-0000-000000000000' }, 'choice_invalid']]) {
    const r = await call('POST', '/api/coach/clients', { ...ok, ...patch }, coach);
    assert.equal(r.status, 400, err); assert.equal((await r.json()).error, err);
  }
  assert.equal((await get('/api/coach/clients')).length, before);
});

test('edit, archive keeps the trainee able to log in, restore', async () => {
  const id = ids.newClient;
  const e = await call('POST', '/api/coach/clients/' + id, { name: 'Renamed', phone: '970591234569', currency: 'ILS', gym_id: gyms[1].id }, coach);
  assert.equal(e.status, 200);
  const c = await get('/api/coach/clients/' + id);
  assert.deepEqual([c.name, c.currency, c.gym_id], ['Renamed', 'ILS', gyms[1].id]);
  // archive the trainee who has a login (bara): hidden from lists, can still log in
  const bara = (await get('/api/coach/clients')).find((x) => x.name.startsWith('Bara')).id;
  assert.equal((await call('POST', `/api/coach/clients/${bara}/archive`, {}, coach)).status, 200);
  assert.equal((await get('/api/coach/clients')).some((x) => x.id === bara), false);
  assert.equal((await get('/api/coach/clients?archived=1')).some((x) => x.id === bara), true);
  assert.equal((await call('POST', '/api/auth/login', { username: 'bara', password: DEMO_TRAINEE_PASSWORD, as: 'client' })).status, 200);
  assert.equal((await call('POST', `/api/coach/clients/${bara}/restore`, {}, coach)).status, 200);
  assert.equal((await get('/api/coach/clients')).some((x) => x.id === bara), true);
});

test('link: new trainees get a setup link, trainees with a login get a reset link; old links die', async () => {
  const a = await (await call('POST', `/api/coach/clients/${ids.newClient}/link`, {}, coach)).json();
  assert.equal(a.kind, 'setup');
  assert.equal((await (await call('GET', '/api/invite/' + ids.setupToken)).json()).state, 'used'); // replaced by the newer link
  const bara = (await get('/api/coach/clients')).find((x) => x.name.startsWith('Bara')).id;
  const b = await (await call('POST', `/api/coach/clients/${bara}/link`, {}, coach)).json();
  assert.equal(b.kind, 'reset');
  const info = await (await call('GET', '/api/invite/' + b.path.split('/').pop())).json();
  assert.deepEqual([info.kind, info.username], ['reset', 'bara']);
});

test('settings: gyms, package types, currency', async () => {
  assert.equal((await call('POST', '/api/coach/gyms', { name: 'prime' }, coach)).status, 409); // duplicate name, any case
  const g = await (await call('POST', '/api/coach/gyms', { name: 'Gold Gym' }, coach)).json();
  assert.equal((await call('POST', '/api/coach/gyms/' + g.id, { name: 'Gold Gym 2' }, coach)).status, 200);
  const p = await (await call('POST', '/api/coach/package-types', { name: '8-class', classes: 8, price_minor: 90000 }, coach)).json();
  assert.equal((await call('POST', '/api/coach/package-types/' + p.id, { name: '8-class', classes: 0, price_minor: 1 }, coach)).status, 400);
  assert.equal((await call('POST', '/api/coach/settings', { default_currency: 'USD', auto_confirm_hours: 24 }, coach)).status, 200);
  const s = await get('/api/coach/settings');
  assert.deepEqual([s.default_currency, s.auto_confirm_hours, s.gyms.some((x) => x.name === 'Gold Gym 2')], ['USD', 24, true]);
  assert.equal((await call('POST', '/api/coach/settings', { default_currency: 'EUR' }, coach)).status, 400);
});

test('log payment: updates paid/owed, refuses more than owed, a future date, no package, trainees', async () => {
  const list = await get('/api/coach/clients');
  const bara = list.find((c) => c.name.startsWith('Bara')).id;
  const today = new Date().toISOString().slice(0, 10);
  assert.equal((await call('POST', `/api/coach/clients/${bara}/payments`, { amount_minor: 10000, paid_on: today }, trainee)).status, 403);
  const tooMuch = await call('POST', `/api/coach/clients/${bara}/payments`, { amount_minor: 30001, paid_on: today }, coach);
  assert.equal(tooMuch.status, 400); assert.equal((await tooMuch.json()).error, 'payment_exceeds_owed');
  assert.equal((await (await call('POST', `/api/coach/clients/${bara}/payments`, { amount_minor: 0, paid_on: today }, coach)).json()).error, 'amount_invalid');
  assert.equal((await (await call('POST', `/api/coach/clients/${bara}/payments`, { amount_minor: 100, paid_on: '2099-01-01' }, coach)).json()).error, 'dates_invalid');
  const ok = await call('POST', `/api/coach/clients/${bara}/payments`, { amount_minor: 10000, paid_on: today, note: 'cash' }, coach);
  assert.equal(ok.status, 201);
  const d = await get(`/api/coach/clients/${bara}`);
  assert.deepEqual([d.paid_minor, d.owed_minor, d.payments.length], [100000, 20000, 3]);
  const done = await call('POST', `/api/coach/clients/${bara}/payments`, { amount_minor: 20000, paid_on: today }, coach);
  assert.equal(done.status, 201);
  assert.equal((await get(`/api/coach/clients/${bara}`)).owed_minor, 0);
  assert.equal((await (await call('POST', `/api/coach/clients/${bara}/payments`, { amount_minor: 100, paid_on: today }, coach)).json()).error, 'payment_exceeds_owed');
  const h = await sql`SELECT kind, undo FROM history WHERE client_id = ${bara} AND kind = 'payment_logged'`;
  assert.equal(h.length, 2); assert.equal(h[0].undo.type, 'void_payment');
});

test('new package adds to the classes left; with none left a fresh package starts', async () => {
  const list = await get('/api/coach/clients');
  const type = (await get('/api/coach/settings')).package_types[0];
  const tariq = list.find((c) => c.name === 'طارق عواودة'); // 10 left, fully paid
  const post = (cid, b, who = coach) => call('POST', `/api/coach/clients/${cid}/packages`, b, who);
  const body = { package_type_id: type.id, price_minor: 120000, first_payment_minor: 50000 };
  assert.equal((await (await post(tariq.id, { ...body, first_payment_minor: 130000 })).json()).error, 'payment_exceeds_price');
  assert.equal((await post(tariq.id, body, trainee)).status, 403);
  const r = await post(tariq.id, body);
  assert.equal(r.status, 201); assert.equal((await r.json()).extended, true);
  const d = await get(`/api/coach/clients/${tariq.id}`);
  assert.deepEqual([d.classes_total, d.classes_left, d.price_minor, d.paid_minor, d.owed_minor], [24, 22, 240000, 170000, 70000]);
  assert.equal('valid_until' in d, false, 'packages have no end date');
  // no classes left: the next purchase is a fresh package
  const abi = list.find((c) => c.name === 'أبي شرار'); // 10 of 12 used
  const cls = await sql`SELECT id FROM classes WHERE client_id = ${abi.id} LIMIT 2`;
  await sql`INSERT INTO classes (client_id, package_id, gym_id, starts_at, status) SELECT ${abi.id}, package_id, gym_id, now() - interval '1 day', 'completed' FROM classes WHERE id = ${cls[0].id}`;
  await sql`INSERT INTO classes (client_id, package_id, gym_id, starts_at, status) SELECT ${abi.id}, package_id, gym_id, now() - interval '1 day', 'no_show' FROM classes WHERE id = ${cls[0].id}`;
  assert.equal((await get(`/api/coach/clients/${abi.id}`)).classes_left, 0);
  const f = await post(abi.id, { ...body, first_payment_minor: 0 });
  assert.equal((await f.json()).extended, false);
  const a = await get(`/api/coach/clients/${abi.id}`);
  assert.deepEqual([a.classes_total, a.classes_left], [12, 12]);
});

test('currency is locked once a client has a payment', async () => {
  const list = await get('/api/coach/clients');
  const yusuf = list.find((c) => c.name === 'Yusuf Amer'); // has payments
  const gym = (await get('/api/coach/settings')).gyms[0].id;
  const edit = (id, currency) => call('POST', `/api/coach/clients/${id}`, { name: 'Yusuf Amer', phone: '970591000004', currency, gym_id: gym }, coach);
  const bad = await edit(yusuf.id, 'USD');
  assert.equal(bad.status, 400); assert.equal((await bad.json()).error, 'currency_locked');
  assert.equal((await edit(yusuf.id, 'ILS')).status, 200, 'saving the same currency is fine');
  assert.equal((await get(`/api/coach/clients/${yusuf.id}`)).has_payments, true);
  const hamza = list.find((c) => c.name === 'Hamza Odeh');
  const owed = (await get(`/api/coach/clients/${hamza.id}`));
  assert.equal(owed.membership_days_left, -3);
});
