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
  for (const f of ['0001_init.sql', '0002_settings.sql', '0003_no_package_expiry.sql', '0004_last_entry.sql']) await db.exec(readFileSync(new URL('../db/migrations/' + f, import.meta.url), 'utf8'));
  setSql(async (s, ...v) => (await db.sql(s, ...v)).rows);
  await seedDemo(sql);
  coach = cookieOf(await call('POST', '/api/auth/login', { ...DEMO_COACH, as: 'coach' }));
  trainee = cookieOf(await call('POST', '/api/auth/login', { username: 'bara', password: DEMO_TRAINEE_PASSWORD, as: 'client' }));
  gyms = (await get('/api/coach/settings')).gyms;
  await db.query("UPDATE settings SET value = '720' WHERE key = 'auto_confirm_hours'"); // keep the sweep out of the way of tests that use past dates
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
    price_minor: 120000, first_payment_minor: 60000, membership_starts: '2026-12-01', membership_ends: '2027-01-01' };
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
  const ok = { name: 'Bad', phone: '970591234568', lang: 'ar', gym_id: gyms[0].id, package_type_id: types[0].id,
    price_minor: 100000, first_payment_minor: 0, membership_starts: '2026-12-01', membership_ends: '2027-01-01' };
  const before = (await get('/api/coach/clients')).length;
  for (const [patch, err] of [[{ name: ' ' }, 'name_required'], [{ phone: '12' }, 'phone_invalid'], [{ first_payment_minor: 200000 }, 'payment_exceeds_price'],
    [{ membership_ends: '2026-11-01' }, 'dates_invalid'], [{ membership_starts: '2026-02-30' }, 'dates_invalid'],
    [{ gym_id: 'nope' }, 'choice_required'], [{ gym_id: '00000000-0000-0000-0000-000000000000' }, 'choice_invalid']]) {
    const r = await call('POST', '/api/coach/clients', { ...ok, ...patch }, coach);
    assert.equal(r.status, 400, err); assert.equal((await r.json()).error, err);
  }
  assert.equal((await get('/api/coach/clients')).length, before);
});

test('edit, archive keeps the trainee able to log in, restore', async () => {
  const id = ids.newClient;
  const e = await call('POST', '/api/coach/clients/' + id, { name: 'Renamed', phone: '970591234569', gym_id: gyms[1].id }, coach);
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

test('settings: gyms, package types', async () => {
  assert.equal((await call('POST', '/api/coach/gyms', { name: 'prime' }, coach)).status, 409); // duplicate name, any case
  const g = await (await call('POST', '/api/coach/gyms', { name: 'Gold Gym' }, coach)).json();
  assert.equal((await call('POST', '/api/coach/gyms/' + g.id, { name: 'Gold Gym 2' }, coach)).status, 200);
  const p = await (await call('POST', '/api/coach/package-types', { name: '8-class', classes: 8, price_minor: 90000 }, coach)).json();
  assert.equal((await call('POST', '/api/coach/package-types/' + p.id, { name: '8-class', classes: 0, price_minor: 1 }, coach)).status, 400);
  assert.equal((await call('POST', '/api/coach/settings', { auto_confirm_hours: 24 }, coach)).status, 200);
  const s = await get('/api/coach/settings');
  assert.deepEqual([s.auto_confirm_hours, s.gyms.some((x) => x.name === 'Gold Gym 2')], [24, true]);
  await db.query("UPDATE settings SET value = '720' WHERE key = 'auto_confirm_hours'");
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
  await sql`INSERT INTO classes (client_id, package_id, gym_id, starts_at, status) SELECT ${abi.id}, package_id, gym_id, now() - interval '1 day', 'completed' FROM classes WHERE id = ${cls[0].id}`;
  assert.equal((await get(`/api/coach/clients/${abi.id}`)).classes_left, 0);
  const f = await post(abi.id, { ...body, first_payment_minor: 0 });
  assert.equal((await f.json()).extended, false);
  const a = await get(`/api/coach/clients/${abi.id}`);
  assert.deepEqual([a.classes_total, a.classes_left], [12, 12]);
});

test('a client with payments and an expired gym membership', async () => {
  const list = await get('/api/coach/clients');
  const yusuf = list.find((c) => c.name === 'Yusuf Amer'); // has payments
  assert.equal((await get(`/api/coach/clients/${yusuf.id}`)).has_payments, true);
  assert.equal(yusuf.currency, 'ILS');
  const hamza = list.find((c) => c.name === 'Hamza Odeh');
  const owed = (await get(`/api/coach/clients/${hamza.id}`));
  assert.equal(owed.membership_days_left, -3);
});

test('classes: book, schedule, move, status', async () => {
  const list = await get('/api/coach/clients');
  const bara = list.find((c) => c.name.startsWith('Bara'));
  const book = (client_id, date, time) => call('POST', '/api/coach/classes', { client_id, date, time }, coach);
  // booking
  const ok = await book(bara.id, '2099-01-05', '16:00');
  assert.equal(ok.status, 201);
  const k = await ok.json();
  assert.equal(k.after_membership, true, 'after the gym membership end date: a warning flag, not a block');
  assert.equal((await book(bara.id, '2099-01-05', '16:00')).status, 409, 'same client, same time');
  const other = list.find((c) => c.name.startsWith('Hamza'));
  assert.equal((await book(other.id, '2099-01-05', '16:00')).status, 409, 'another client at the same time');
  assert.equal((await book(other.id, '2099-01-08', '16:00')).status, 201, 'a different day is fine');
  assert.equal((await book(bara.id, '2099-02-30', '16:00')).status, 400);
  assert.equal((await book(bara.id, '2099-01-06', '25:00')).status, 400);
  // schedule shows it at local time with a session number
  const day = await get('/api/coach/schedule?from=2099-01-05&to=2099-01-05');
  assert.equal(day.length, 1);
  assert.deepEqual([day[0].client_name.startsWith('Bara'), day[0].time, day[0].status, day[0].gym_name, day[0].classes_total], [true, '16:00', 'scheduled', 'Prime', 12]);
  assert.ok(day[0].session >= 1);
  // move
  assert.equal((await call('POST', `/api/coach/classes/${k.id}/move`, { date: '2099-01-06', time: '11:30' }, coach)).status, 200);
  assert.equal((await get('/api/coach/schedule?from=2099-01-05&to=2099-01-05')).length, 0);
  assert.equal((await get('/api/coach/schedule?from=2099-01-06&to=2099-01-06'))[0].time, '11:30');
  // status
  assert.equal((await call('POST', `/api/coach/classes/${k.id}/status`, { status: 'bogus' }, coach)).status, 400);
  const before = (await get(`/api/coach/clients/${bara.id}`)).classes_left;
  const done = (id) => call('POST', `/api/coach/classes/${id}/status`, { status: 'completed' }, coach);
  const early = await done(k.id);
  assert.equal(early.status, 400); assert.equal((await early.json()).error, 'class_not_started', 'a future class cannot be completed');
  assert.equal((await call('POST', `/api/coach/classes/${k.id}/status`, { status: 'cancelled' }, coach)).status, 200, 'a future class can be cancelled');
  assert.equal((await get(`/api/coach/clients/${bara.id}`)).classes_left, before);
  assert.equal((await done(k.id)).status, 400, 'a closed class cannot change');
  assert.equal((await call('POST', `/api/coach/classes/${k.id}/move`, { date: '2099-01-07', time: '10:00' }, coach)).status, 400);
  // a past scheduled class reads as pending
  const yday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  const past = await (await book(bara.id, yday, '00:10')).json();
  assert.equal((await get(`/api/coach/schedule?from=${yday}&to=${yday}`)).find((x) => x.id === past.id).status, 'pending');
  assert.equal((await done(past.id)).status, 200);
  assert.equal((await get(`/api/coach/clients/${bara.id}`)).classes_left, before - 1);
  // a cancelled class is not deducted and frees its slot
  const c0 = await get(`/api/coach/clients/${bara.id}`);
  const cx = await (await book(bara.id, '2099-01-20', '10:00')).json();
  assert.equal((await get(`/api/coach/clients/${bara.id}`)).bookable, c0.bookable - 1);
  assert.equal((await call('POST', `/api/coach/classes/${cx.id}/status`, { status: 'cancelled' }, coach)).status, 200);
  const c1 = await get(`/api/coach/clients/${bara.id}`);
  assert.deepEqual([c1.classes_left, c1.bookable], [c0.classes_left, c0.bookable]);
  assert.equal((await book(bara.id, '2099-01-20', '10:00')).status, 201, 'the cancelled slot can be booked again');
  // trainees cannot book
  assert.equal((await call('POST', '/api/coach/classes', { client_id: bara.id, date: '2099-01-09', time: '10:00' }, trainee)).status, 403);
});

test('classes: booking is blocked when every class is used or booked', async () => {
  const list = await get('/api/coach/clients');
  const tariq = list.find((c) => c.name === 'طارق عواودة');
  const book = (n) => call('POST', '/api/coach/classes', { client_id: tariq.id, date: '2099-03-' + String(n).padStart(2, '0'), time: '10:00' }, coach);
  let last = 201, n = 1;
  while (last === 201 && n < 30) { last = (await book(n++)).status; }
  assert.equal(last, 400);
  assert.equal((await (await book(n)).json()).error, 'no_classes_left');
  assert.equal((await get(`/api/coach/clients/${tariq.id}`)).bookable, 0);
});

test('gym membership: renew monthly, entries by class completion, entries marked by the coach', async () => {
  const list = await get('/api/coach/clients');
  const find = (n) => list.find((c) => c.name.startsWith(n));
  const renew = (id, body) => call('POST', `/api/coach/clients/${id}/membership`, body, coach);
  // a running membership continues from its end date
  const bara = find('Bara'); const oldEnd = (await get(`/api/coach/clients/${bara.id}`)).membership_ends;
  assert.equal((await renew(bara.id, { kind: 'monthly', ends_on: oldEnd })).status, 400, 'new end must be after the start');
  assert.equal((await renew(bara.id, { kind: 'monthly', ends_on: '2027-02-20' })).status, 200);
  const b = await get(`/api/coach/clients/${bara.id}`);
  assert.deepEqual([b.membership_starts, b.membership_ends, b.membership_kind], [oldEnd, '2027-02-20', 'monthly']);
  // an expired one starts today
  const hamza = find('Hamza'); assert.ok((await get(`/api/coach/clients/${hamza.id}`)).membership_days_left < 0);
  assert.equal((await renew(hamza.id, { kind: 'monthly', ends_on: '2099-01-01' })).status, 200);
  const h = await get(`/api/coach/clients/${hamza.id}`);
  assert.ok(h.membership_days_left > 0 && h.membership_starts <= h.membership_ends);
  // entries: one entry is used per completed class; leftovers carry over on renewal
  const yusuf = find('Yusuf');
  assert.equal((await renew(yusuf.id, { kind: 'entries', entries_total: 0 })).status, 400);
  assert.equal((await renew(yusuf.id, { kind: 'entries', entries_total: 2 })).status, 200);
  let y = await get(`/api/coach/clients/${yusuf.id}`);
  assert.deepEqual([y.membership_kind, y.entries_total, y.entries_used, y.membership_ends], ['entries', 2, 0, null]);
  const book = (d) => call('POST', '/api/coach/classes', { client_id: yusuf.id, date: d, time: '09:00' }, coach);
  const yd = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  const book2 = (t) => call('POST', '/api/coach/classes', { client_id: yusuf.id, date: yd, time: t }, coach);
  const k1 = await (await book2('00:20')).json(); const k2 = await (await book2('00:30')).json();
  await call('POST', `/api/coach/classes/${k1.id}/status`, { status: 'completed' }, coach);
  y = await get(`/api/coach/clients/${yusuf.id}`); assert.equal(y.entries_used, 1);
  assert.equal((await book('2099-05-01')).status, 201, 'booking stays open while entries are left');
  assert.equal((await renew(yusuf.id, { kind: 'entries', entries_total: 5 })).status, 200);
  y = await get(`/api/coach/clients/${yusuf.id}`); assert.deepEqual([y.entries_total, y.entries_used], [7, 1], 'new entries are added on top');
  // a class completed after the entries ran out cannot push the count over the total
  await renew(yusuf.id, { kind: 'entries', entries_total: 1 });
  // finish them all, then booking is blocked
  const abi = find('أبي');
  await renew(abi.id, { kind: 'entries', entries_total: 1 });
  const a1 = await (await call('POST', '/api/coach/classes', { client_id: abi.id, date: '2020-05-01', time: '09:00' }, coach)).json();
  await call('POST', `/api/coach/classes/${a1.id}/status`, { status: 'completed' }, coach);
  const a = await get(`/api/coach/clients/${abi.id}`); assert.deepEqual([a.entries_used, !!a.last_entry_on], [1, true]);
  const blocked = await call('POST', '/api/coach/classes', { client_id: abi.id, date: '2099-06-01', time: '09:00' }, coach);
  assert.deepEqual([blocked.status, (await blocked.json()).error], [400, 'no_entries_left']);
  // renewing once they are finished starts a fresh pass and booking opens again
  await renew(abi.id, { kind: 'entries', entries_total: 3 });
  const a2 = await get(`/api/coach/clients/${abi.id}`); assert.deepEqual([a2.entries_total, a2.entries_used], [3, 0]);
  assert.equal((await call('POST', '/api/coach/classes', { client_id: abi.id, date: '2099-06-01', time: '09:00' }, coach)).status, 201);
  assert.equal((await renew(abi.id, { kind: 'weekly' })).status, 400);
  assert.equal((await call('POST', `/api/coach/clients/${abi.id}/membership`, { kind: 'monthly', ends_on: '2099-01-01' }, trainee)).status, 403);
});

test('trainee API: home, classes, payments, confirm a pending class, coach-only/limits', async () => {
  assert.equal((await call('GET', '/api/client/home', null, coach)).status, 403);
  assert.equal((await call('GET', '/api/client/home')).status, 403);
  const home = await get('/api/client/home', trainee);
  const left0 = home.package.left;
  assert.equal(home.membership.kind, 'monthly');
  // book a class in the past for Bara -> shows as pending, trainee confirms it
  const id = (await get('/api/coach/clients')).find((c) => c.name.startsWith('Bara')).id;
  const past = new Date(Date.now() - 3 * 86400000).toISOString().slice(0, 10);
  await db.query(`INSERT INTO classes (client_id, package_id, starts_at, status) SELECT client_id, id, $1::timestamptz, 'scheduled' FROM packages WHERE client_id = $2 ORDER BY created_at DESC LIMIT 1`, [past + 'T10:00:00Z', id]);
  const h2 = await get('/api/client/home', trainee);
  assert.equal(h2.pending.length, 1);
  const k = h2.pending[0];
  assert.equal((await call('POST', `/api/client/classes/${k.id}/confirm`, {}, trainee)).status, 200);
  assert.equal((await call('POST', `/api/client/classes/${k.id}/confirm`, {}, trainee)).status, 400); // already closed
  assert.equal((await get('/api/client/home', trainee)).package.left, left0 - 1);
  const cl = await get('/api/client/classes', trainee);
  assert.ok(cl.past.some((x) => x.id === k.id && x.status === 'completed'));
  const pay = await get('/api/client/payments', trainee);
  assert.ok(pay.log.length >= 1);
  // another trainee cannot confirm a class that is not theirs
  const tariq = cookieOf(await call('POST', '/api/auth/login', { username: 'tariq', password: DEMO_TRAINEE_PASSWORD, as: 'client' }));
  await db.query(`INSERT INTO classes (client_id, package_id, starts_at, status) SELECT client_id, id, now() - interval '2 hours', 'scheduled' FROM packages WHERE client_id = $1 LIMIT 1`, [id]);
  const p2 = (await get('/api/client/home', trainee)).pending[0];
  assert.equal((await call('POST', `/api/client/classes/${p2.id}/confirm`, {}, tariq)).status, 404);
  // renew monthly gym by self, entries refused
  const m = await call('POST', '/api/client/membership', { kind: 'monthly', ends_on: '2099-01-01' }, trainee);
  assert.equal(m.status, 200);
  assert.equal((await call('POST', '/api/client/membership', { kind: 'entries', entries_total: 5 }, trainee)).status, 400);
});

test('classes nobody confirmed are auto-completed after the Settings hours', async () => {
  await db.query("UPDATE settings SET value = '48' WHERE key = 'auto_confirm_hours'");
  const id = (await get('/api/coach/clients')).find((c) => c.name.startsWith('Bara')).id;
  const before = (await get('/api/client/home', trainee)).package.left;
  await db.query(`INSERT INTO classes (client_id, package_id, starts_at, status) SELECT client_id, id, now() - interval '60 hours', 'scheduled' FROM packages WHERE client_id = $1 ORDER BY created_at DESC LIMIT 1`, [id]);
  const after = (await get('/api/client/home', trainee)).package.left;
  assert.equal(after, before - 1);
});
