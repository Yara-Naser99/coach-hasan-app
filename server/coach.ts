import { sql } from './db.ts';
import { newToken, sha256 } from './auth.ts';
import { currentUser } from './session.ts';

export const APP_TZ = 'Asia/Hebron';
export const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
export const bad = (error: string, status = 400) => json({ error }, status);
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f-]{36}$/i;
const intIn = (v: unknown, min: number, max: number) => Number.isInteger(v) && (v as number) >= min && (v as number) <= max;
const text = (v: unknown, max: number) => { const s = String(v ?? '').trim(); return s && s.length <= max ? s : null; };
export const validDate = (s: unknown) => typeof s === 'string' && ISO.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z')) && new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s;

export const CLIENT_SELECT = `
  c.id, c.name, c.phone, c.lang, c.currency, c.gym_id, g.name AS gym_name, g.logo_url,
  (c.archived_at IS NOT NULL) AS archived, to_char(c.archived_at AT TIME ZONE $1, 'YYYY-MM-DD') AS archived_on, (c.user_id IS NOT NULL) AS has_login, u.username,
  p.id AS package_id, p.classes_total, p.price_minor, p.starts_on::text AS package_starts,
  EXISTS (SELECT 1 FROM payments px WHERE px.client_id = c.id AND px.voided_at IS NULL) AS has_payments,
  pt.name AS package_name,
  COALESCE((SELECT sum(amount_minor) FROM payments pay WHERE pay.package_id = p.id AND pay.voided_at IS NULL), 0)::int AS paid_minor,
  (SELECT count(*) FROM classes cl WHERE cl.package_id = p.id AND cl.status = 'completed')::int AS classes_used,
  (SELECT count(*) FROM classes cl WHERE cl.package_id = p.id AND cl.status <> 'cancelled')::int AS classes_booked,
  m.id AS membership_id, m.kind AS membership_kind, m.starts_on::text AS membership_starts, m.ends_on::text AS membership_ends,
  m.entries_total, m.entries_used, m.entry_rule, m.last_entry_on::text AS last_entry_on,
  (m.ends_on - (now() AT TIME ZONE $1)::date)::int AS membership_days_left`;
export const CLIENT_FROM = `
  FROM clients c
  LEFT JOIN gyms g ON g.id = c.gym_id
  LEFT JOIN users u ON u.id = c.user_id
  LEFT JOIN LATERAL (SELECT * FROM packages WHERE client_id = c.id ORDER BY created_at DESC LIMIT 1) p ON true
  LEFT JOIN package_types pt ON pt.id = p.type_id
  LEFT JOIN LATERAL (SELECT * FROM memberships WHERE client_id = c.id ORDER BY created_at DESC LIMIT 1) m ON true`;

// Runs a hand-built query through the tagged-template layer.
export async function raw(query: string, params: unknown[]) {
  const parts = query.split(/\$\d+/);
  const order = [...query.matchAll(/\$(\d+)/g)].map((m) => Number(m[1]) - 1);
  const strings = Object.assign([...parts], { raw: [...parts] }) as unknown as TemplateStringsArray;
  return sql(strings, ...order.map((i) => params[i]));
}

export function shape(r: any) {
  const left = r.package_id ? r.classes_total - r.classes_used : null;
  return { ...r, classes_left: left, bookable: r.package_id ? r.classes_total - r.classes_booked : 0, owed_minor: r.package_id ? Math.max(0, r.price_minor - r.paid_minor) : 0 };
}

async function listClients(url: URL) {
  const gym = url.searchParams.get('gym');
  const archived = url.searchParams.get('archived') === '1';
  const q = (url.searchParams.get('q') ?? '').trim().toLowerCase();
  const rows = await raw(`SELECT ${CLIENT_SELECT} ${CLIENT_FROM} WHERE (c.archived_at IS NOT NULL) = $2 ORDER BY lower(c.name)`, [APP_TZ, archived]);
  return json(rows.map(shape).filter((r: any) =>
    (!gym || r.gym_id === gym) && (!q || r.name.toLowerCase().includes(q) || (r.phone ?? '').includes(q.replace(/\D/g, '') || '\u0000'))));
}

async function getClient(id: string) {
  const rows = await raw(`SELECT ${CLIENT_SELECT} ${CLIENT_FROM} WHERE c.id = $2`, [APP_TZ, id]);
  if (!rows[0]) return bad('not_found', 404);
  const payments = await sql`SELECT id, amount_minor, paid_on::text AS paid_on FROM payments WHERE client_id = ${id} AND voided_at IS NULL AND package_id = ${rows[0].package_id} ORDER BY paid_on, created_at`;
  const classes = await sql`SELECT id, starts_at, CASE WHEN status = 'scheduled' AND starts_at < now() THEN 'pending' ELSE status END AS status FROM classes WHERE client_id = ${id} ORDER BY starts_at DESC LIMIT 10`;
  return json({ ...shape(rows[0]), payments, classes });
}

async function createInvite(clientId: string, kind: 'setup' | 'reset') {
  await sql`UPDATE invites SET used_at = now() WHERE client_id = ${clientId} AND kind = ${kind} AND used_at IS NULL`; // older unused links stop working
  const token = newToken();
  await sql`INSERT INTO invites (client_id, kind, token_hash, expires_at) VALUES (${clientId}, ${kind}, ${sha256(token)}, now() + interval '24 hours')`;
  return `/setup/${token}`;
}

function parsePhone(v: unknown) { const p = String(v ?? '').replace(/\D/g, ''); return /^\d{8,15}$/.test(p) ? p : null; }

async function addClient(b: any) {
  const name = text(b.name, 80), phone = parsePhone(b.phone);
  if (!name) return bad('name_required');
  if (!phone) return bad('phone_invalid');
  if (!['ar', 'en'].includes(b.lang)) return bad('lang_invalid');
  if (!UUID.test(b.gym_id ?? '') || !UUID.test(b.package_type_id ?? '')) return bad('choice_required');
  if (!intIn(b.price_minor, 0, 100_000_000) || !intIn(b.first_payment_minor, 0, 100_000_000)) return bad('amount_invalid');
  if (b.first_payment_minor > b.price_minor) return bad('payment_exceeds_price');
  if (!validDate(b.membership_starts) || !validDate(b.membership_ends) || b.membership_ends <= b.membership_starts) return bad('dates_invalid');
  const gym = (await sql`SELECT id FROM gyms WHERE id = ${b.gym_id} AND active`)[0];
  const type = (await sql`SELECT id, name, classes FROM package_types WHERE id = ${b.package_type_id} AND active`)[0];
  if (!gym || !type) return bad('choice_invalid');

  const created = await sql`INSERT INTO clients (name, phone, lang, currency, gym_id) VALUES (${name}, ${phone}, ${b.lang}, 'ILS', ${gym.id}) RETURNING id`;
  const id = created[0].id;
  try {
    const pkg = await sql`INSERT INTO packages (client_id, type_id, classes_total, price_minor, starts_on)
      VALUES (${id}, ${type.id}, ${type.classes}, ${b.price_minor}, (now() AT TIME ZONE ${APP_TZ})::date) RETURNING id`;
    if (b.first_payment_minor > 0)
      await sql`INSERT INTO payments (client_id, package_id, amount_minor, paid_on) VALUES (${id}, ${pkg[0].id}, ${b.first_payment_minor}, (now() AT TIME ZONE ${APP_TZ})::date)`;
    await sql`INSERT INTO memberships (client_id, gym_id, kind, starts_on, ends_on) VALUES (${id}, ${gym.id}, 'monthly', ${b.membership_starts}::date, ${b.membership_ends}::date)`;
    await sql`INSERT INTO history (client_id, actor, kind, summary, details) VALUES (${id}, 'coach', 'client_added', ${'Client added'},
      ${JSON.stringify({ name, lang: b.lang, package: type.name, price_minor: b.price_minor, first_payment_minor: b.first_payment_minor, membership_ends: b.membership_ends })}::jsonb)`;
    const invite = await createInvite(id, 'setup');
    return json({ id, invite_path: invite }, 201);
  } catch (e) {
    await sql`DELETE FROM clients WHERE id = ${id}`; // do not leave a half-created client behind
    throw e;
  }
}

export const TODAY = `(now() AT TIME ZONE '${APP_TZ}')::date`;

async function logPayment(id: string, b: any) {
  const cur = (await raw(`SELECT ${CLIENT_SELECT} ${CLIENT_FROM} WHERE c.id = $2`, [APP_TZ, id]))[0];
  if (!cur) return bad('not_found', 404);
  if (!cur.package_id) return bad('no_package');
  if (!intIn(b.amount_minor, 1, 100_000_000)) return bad('amount_invalid');
  if (!validDate(b.paid_on)) return bad('dates_invalid');
  if ((await raw(`SELECT $1::date > ${TODAY} AS future`, [b.paid_on]))[0]?.future) return bad('dates_invalid');
  const owed = Math.max(0, cur.price_minor - cur.paid_minor);
  if (b.amount_minor > owed) return bad('payment_exceeds_owed');
  const note = b.note ? text(b.note, 200) : null;
  if (b.note && !note) return bad('note_invalid');
  const pay = await sql`INSERT INTO payments (client_id, package_id, amount_minor, paid_on, note) VALUES (${id}, ${cur.package_id}, ${b.amount_minor}, ${b.paid_on}::date, ${note}) RETURNING id`;
  await sql`INSERT INTO history (client_id, actor, kind, summary, details, undo) VALUES (${id}, 'coach', 'payment_logged', 'Payment logged',
    ${JSON.stringify({ amount_minor: b.amount_minor, paid_on: b.paid_on, note })}::jsonb, ${JSON.stringify({ type: 'void_payment', payment_id: pay[0].id })}::jsonb)`;
  return json({ id: pay[0].id }, 201);
}

async function newPackage(id: string, b: any) {
  const cur = (await raw(`SELECT ${CLIENT_SELECT} ${CLIENT_FROM} WHERE c.id = $2`, [APP_TZ, id]))[0];
  if (!cur) return bad('not_found', 404);
  if (!UUID.test(b.package_type_id ?? '')) return bad('choice_required');
  if (!intIn(b.price_minor, 0, 100_000_000) || !intIn(b.first_payment_minor, 0, 100_000_000)) return bad('amount_invalid');
  if (b.first_payment_minor > b.price_minor) return bad('payment_exceeds_price');
  const type = (await sql`SELECT id, name, classes FROM package_types WHERE id = ${b.package_type_id} AND active`)[0];
  if (!type) return bad('choice_invalid');

  // A package is only a count of classes. Classes left are kept: buying again adds to the same package.
  if (cur.package_id && cur.classes_total - cur.classes_used > 0) {
    await sql`UPDATE packages SET classes_total = classes_total + ${type.classes}, price_minor = price_minor + ${b.price_minor} WHERE id = ${cur.package_id}`;
    let payId: string | null = null;
    if (b.first_payment_minor > 0)
      payId = (await raw(`INSERT INTO payments (client_id, package_id, amount_minor, paid_on) VALUES ($1, $2, $3, ${TODAY}) RETURNING id`, [id, cur.package_id, b.first_payment_minor]))[0].id;
    await sql`INSERT INTO history (client_id, actor, kind, summary, details, undo) VALUES (${id}, 'coach', 'package_added', 'Package added',
      ${JSON.stringify({ package: type.name, classes_added: type.classes, price_minor: b.price_minor, first_payment_minor: b.first_payment_minor, extended: true })}::jsonb,
      ${JSON.stringify({ type: 'revert_extend', package_id: cur.package_id, classes: type.classes, price_minor: b.price_minor, payment_id: payId })}::jsonb)`;
    return json({ id: cur.package_id, extended: true }, 201);
  }
  // No classes left: a fresh package starts today.
  const pkg = (await raw(`INSERT INTO packages (client_id, type_id, classes_total, price_minor, starts_on) VALUES ($1, $2, $3, $4, ${TODAY}) RETURNING id`, [id, type.id, type.classes, b.price_minor]))[0];
  if (b.first_payment_minor > 0)
    await raw(`INSERT INTO payments (client_id, package_id, amount_minor, paid_on) VALUES ($1, $2, $3, ${TODAY})`, [id, pkg.id, b.first_payment_minor]);
  await sql`INSERT INTO history (client_id, actor, kind, summary, details, undo) VALUES (${id}, 'coach', 'package_started', 'New package',
    ${JSON.stringify({ package: type.name, price_minor: b.price_minor, first_payment_minor: b.first_payment_minor })}::jsonb, ${JSON.stringify({ type: 'remove_package', package_id: pkg.id })}::jsonb)`;
  return json({ id: pkg.id, extended: false }, 201);
}

async function editClient(id: string, b: any) {
  const name = text(b.name, 80), phone = parsePhone(b.phone);
  if (!name) return bad('name_required');
  if (!phone) return bad('phone_invalid');
  if (!UUID.test(b.gym_id ?? '')) return bad('choice_required');
  if (!(await sql`SELECT 1 FROM gyms WHERE id = ${b.gym_id}`).length) return bad('choice_invalid');
  if (!(await sql`SELECT 1 FROM clients WHERE id = ${id}`).length) return bad('not_found', 404);
  const r = await sql`UPDATE clients SET name = ${name}, phone = ${phone}, gym_id = ${b.gym_id} WHERE id = ${id} RETURNING id`;
  return r.length ? json({ ok: true }) : bad('not_found', 404);
}

async function setArchived(id: string, archived: boolean) {
  const r = archived
    ? await sql`UPDATE clients SET archived_at = now() WHERE id = ${id} AND archived_at IS NULL RETURNING id, name`
    : await sql`UPDATE clients SET archived_at = NULL WHERE id = ${id} AND archived_at IS NOT NULL RETURNING id, name`;
  if (!r.length) return bad('not_found', 404);
  await sql`INSERT INTO history (client_id, actor, kind, summary) VALUES (${id}, 'coach', ${archived ? 'client_archived' : 'client_restored'}, ${archived ? 'Client archived' : 'Client restored'})`;
  return json({ ok: true });
}

async function settings() {
  const rows = await sql`SELECT key, value FROM settings`;
  const s = Object.fromEntries(rows.map((r: any) => [r.key, r.value]));
  const gyms = await sql`SELECT id, name, logo_url, active FROM gyms ORDER BY name`;
  const types = await sql`SELECT id, name, classes, price_minor, active FROM package_types ORDER BY name`;
  return json({ auto_confirm_hours: Number(s.auto_confirm_hours), gyms, package_types: types });
}

async function patchSettings(b: any) {
  if (b.auto_confirm_hours !== undefined) {
    if (!intIn(b.auto_confirm_hours, 1, 720)) return bad('hours_invalid');
    await sql`UPDATE settings SET value = ${String(b.auto_confirm_hours)} WHERE key = 'auto_confirm_hours'`;
  }
  return json({ ok: true });
}

async function saveGym(id: string | null, b: any) {
  const name = text(b.name, 60);
  if (!name) return bad('name_required');
  const dup = await sql`SELECT 1 FROM gyms WHERE lower(name) = ${name.toLowerCase()} AND (${id}::uuid IS NULL OR id <> ${id}::uuid)`;
  if (dup.length) return bad('name_taken', 409);
  if (id) { const r = await sql`UPDATE gyms SET name = ${name} WHERE id = ${id} RETURNING id`; return r.length ? json({ ok: true }) : bad('not_found', 404); }
  const r = await sql`INSERT INTO gyms (name) VALUES (${name}) RETURNING id`;
  return json({ id: r[0].id }, 201);
}

async function savePackageType(id: string | null, b: any) {
  const name = text(b.name, 60);
  if (!name) return bad('name_required');
  if (!intIn(b.classes, 1, 200) || !intIn(b.price_minor, 0, 100_000_000)) return bad('values_invalid');
  if (id) {
    const r = await sql`UPDATE package_types SET name = ${name}, classes = ${b.classes}, price_minor = ${b.price_minor} WHERE id = ${id} RETURNING id`;
    return r.length ? json({ ok: true }) : bad('not_found', 404);
  }
  const r = await sql`INSERT INTO package_types (name, classes, price_minor) VALUES (${name}, ${b.classes}, ${b.price_minor}) RETURNING id`;
  return json({ id: r[0].id }, 201);
}


// ---- Classes (schedule, book, move, status) ----
const validTime = (s: unknown) => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
const LOCAL_TS = (d: string, t: string) => `(($${d}::date + $${t}::time) AT TIME ZONE '${APP_TZ}')`;

async function schedule(url: URL) {
  const from = url.searchParams.get('from'), to = url.searchParams.get('to') ?? from;
  if (!validDate(from) || !validDate(to)) return bad('dates_invalid');
  const rows = await raw(`SELECT * FROM (
      SELECT cl.id, cl.client_id, c.name AS client_name, cl.gym_id, g.name AS gym_name, cl.starts_at,
        to_char(cl.starts_at AT TIME ZONE '${APP_TZ}', 'YYYY-MM-DD') AS day, to_char(cl.starts_at AT TIME ZONE '${APP_TZ}', 'HH24:MI') AS time,
        CASE WHEN cl.status = 'scheduled' AND cl.starts_at < now() THEN 'pending' ELSE cl.status END AS status,
        row_number() OVER (PARTITION BY cl.package_id ORDER BY cl.starts_at)::int AS session, p.classes_total
      FROM classes cl JOIN clients c ON c.id = cl.client_id JOIN packages p ON p.id = cl.package_id LEFT JOIN gyms g ON g.id = cl.gym_id) x
    WHERE day >= $1 AND day <= $2 ORDER BY starts_at`, [from, to]);
  return json(rows);
}

async function bookClass(b: any) {
  if (!UUID.test(b.client_id ?? '')) return bad('choice_required');
  if (!validDate(b.date) || !validTime(b.time)) return bad('dates_invalid');
  const cur = (await raw(`SELECT ${CLIENT_SELECT} ${CLIENT_FROM} WHERE c.id = $2`, [APP_TZ, b.client_id]))[0];
  if (!cur || cur.archived) return bad('not_found', 404);
  if (!cur.package_id) return bad('no_package');
  if (cur.classes_total - cur.classes_booked <= 0) return bad('no_classes_left');
  if (cur.membership_kind === 'entries' && (cur.entries_total ?? 0) - (cur.entries_used ?? 0) <= 0) return bad('no_entries_left');
  if ((await raw(`SELECT 1 FROM classes WHERE starts_at = ${LOCAL_TS('1', '2')} AND status <> 'cancelled'`, [b.date, b.time])).length) return bad('slot_taken', 409);
  const r = await raw(`INSERT INTO classes (client_id, package_id, gym_id, starts_at) VALUES ($1, $2, $3, ${LOCAL_TS('4', '5')}) RETURNING id`, [b.client_id, cur.package_id, cur.gym_id, b.date, b.time]);
  await sql`INSERT INTO history (client_id, actor, kind, summary, details) VALUES (${b.client_id}, 'coach', 'class_booked', 'Class booked', ${JSON.stringify({ class_id: r[0].id, date: b.date, time: b.time })}::jsonb)`;
  return json({ id: r[0].id, after_membership: !!cur.membership_ends && b.date > cur.membership_ends }, 201);
}

async function moveClass(id: string, b: any) {
  if (!validDate(b.date) || !validTime(b.time)) return bad('dates_invalid');
  const k = (await sql`SELECT id, client_id, status FROM classes WHERE id = ${id}`)[0];
  if (!k) return bad('not_found', 404);
  if (!['scheduled', 'pending'].includes(k.status)) return bad('class_closed');
  if ((await raw(`SELECT 1 FROM classes WHERE id <> $3 AND starts_at = ${LOCAL_TS('1', '2')} AND status <> 'cancelled'`, [b.date, b.time, id])).length) return bad('slot_taken', 409);
  await raw(`UPDATE classes SET starts_at = ${LOCAL_TS('1', '2')} WHERE id = $3`, [b.date, b.time, id]);
  const m = (await sql`SELECT ends_on::text AS ends FROM memberships WHERE client_id = ${k.client_id} ORDER BY created_at DESC LIMIT 1`)[0];
  await sql`INSERT INTO history (client_id, actor, kind, summary, details) VALUES (${k.client_id}, 'coach', 'class_moved', 'Class moved', ${JSON.stringify({ class_id: id, date: b.date, time: b.time })}::jsonb)`;
  return json({ ok: true, after_membership: !!m?.ends && b.date > m.ends });
}

export async function finishClass(k: { id: string; client_id: string }, status: 'completed' | 'cancelled', by: 'coach' | 'client' | 'auto') {
  await sql`UPDATE classes SET status = ${status}, confirmed_by = ${by}, confirmed_at = now() WHERE id = ${k.id}`;
  if (status === 'completed') {
    const mm = (await sql`SELECT id, kind, entry_rule, entries_used, entries_total FROM memberships WHERE client_id = ${k.client_id} ORDER BY created_at DESC LIMIT 1`)[0];
    if (mm?.kind === 'entries' && mm.entry_rule === 'class_completed' && mm.entries_used < mm.entries_total) await raw(`UPDATE memberships SET entries_used = entries_used + 1, last_entry_on = ${TODAY} WHERE id = $1`, [mm.id]);
  }
  await sql`INSERT INTO history (client_id, actor, kind, summary, details) VALUES (${k.client_id}, ${by}, 'class_status', ${'Class ' + status}, ${JSON.stringify({ class_id: k.id, status })}::jsonb)`;
}

// A class nobody confirmed within the "auto-confirm" window (Settings) counts as completed.
export async function autoConfirmDue() {
  const hrs = Number((await sql`SELECT value FROM settings WHERE key = 'auto_confirm_hours'`)[0]?.value ?? 48);
  const due = await raw(`SELECT id, client_id FROM classes WHERE status = 'scheduled' AND starts_at < now() - ($1 || ' hours')::interval`, [String(hrs)]);
  for (const k of due) await finishClass(k, 'completed', 'auto');
}

async function setClassStatus(id: string, b: any) {
  if (!['completed', 'cancelled'].includes(b.status)) return bad('status_invalid');
  const k = (await sql`SELECT id, client_id, status, starts_at > now() AS future FROM classes WHERE id = ${id}`)[0];
  if (!k) return bad('not_found', 404);
  if (!['scheduled', 'pending'].includes(k.status)) return bad('class_closed');
  if (b.status === 'completed' && k.future) return bad('class_not_started');
  await finishClass(k, b.status, 'coach');
  return json({ ok: true });
}

// ---- Gym membership: renew, mark an entry used ----
export async function renewMembership(id: string, b: any, actor: 'coach' | 'client' = 'coach') {
  const c = (await raw(`SELECT ${CLIENT_SELECT} ${CLIENT_FROM} WHERE c.id = $2`, [APP_TZ, id]))[0];
  if (!c || c.archived) return bad('not_found', 404);
  const today = (await raw(`SELECT ${TODAY}::text AS d`, []))[0].d as string;
  if (b.kind === 'monthly') {
    if (!validDate(b.ends_on)) return bad('dates_invalid');
    // A membership that is still running continues from its end date; an ended one starts today.
    const start = c.membership_kind === 'monthly' && c.membership_ends && c.membership_ends > today ? c.membership_ends : today;
    if (b.ends_on <= start) return bad('dates_invalid');
    await sql`INSERT INTO memberships (client_id, gym_id, kind, starts_on, ends_on) VALUES (${id}, ${c.gym_id}, 'monthly', ${start}::date, ${b.ends_on}::date)`;
    await sql`INSERT INTO history (client_id, actor, kind, summary, details) VALUES (${id}, ${actor}, 'membership_renewed', 'Gym membership renewed', ${JSON.stringify({ kind: 'monthly', starts_on: start, ends_on: b.ends_on })}::jsonb)`;
    return json({ ok: true });
  }
  if (b.kind === 'entries') {
    if (!intIn(b.entries_total, 1, 500)) return bad('entries_invalid');
    // Entries left on the current pass carry over: the new ones are added on top. Otherwise a new pass starts.
    const cur = c.membership_kind === 'entries' && (c.entries_total ?? 0) - (c.entries_used ?? 0) > 0
      ? (await sql`SELECT id FROM memberships WHERE client_id = ${id} ORDER BY created_at DESC LIMIT 1`)[0] : null;
    if (cur) await sql`UPDATE memberships SET entries_total = entries_total + ${b.entries_total} WHERE id = ${cur.id}`;
    else await sql`INSERT INTO memberships (client_id, gym_id, kind, starts_on, entries_total, entries_used, entry_rule) VALUES (${id}, ${c.gym_id}, 'entries', ${today}::date, ${b.entries_total}, 0, 'class_completed')`;
    await sql`INSERT INTO history (client_id, actor, kind, summary, details) VALUES (${id}, ${actor}, 'membership_renewed', 'Gym membership renewed', ${JSON.stringify({ kind: 'entries', added: b.entries_total, extended: !!cur })}::jsonb)`;
    return json({ ok: true, extended: !!cur });
  }
  return bad('kind_invalid');
}


export async function coachRoutes(req: Request, path: string, body: any): Promise<Response | null> {
  const user = await currentUser(req);
  if (!user || user.role !== 'coach') return bad('forbidden', 403);
  await autoConfirmDue();
  const m = req.method;
  const url = new URL(req.url);
  let x: RegExpMatchArray | null;

  if (path === '/api/coach/settings') return m === 'GET' ? settings() : m === 'POST' ? patchSettings(body) : null;
  if (path === '/api/coach/gyms' && m === 'POST') return saveGym(null, body);
  if ((x = path.match(/^\/api\/coach\/gyms\/([0-9a-f-]{36})$/i)) && m === 'POST') return saveGym(x[1], body);
  if (path === '/api/coach/package-types' && m === 'POST') return savePackageType(null, body);
  if ((x = path.match(/^\/api\/coach\/package-types\/([0-9a-f-]{36})$/i)) && m === 'POST') return savePackageType(x[1], body);

  if (path === '/api/coach/schedule' && m === 'GET') return schedule(url);
  if (path === '/api/coach/classes' && m === 'POST') return bookClass(body);
  if ((x = path.match(/^\/api\/coach\/classes\/([0-9a-f-]{36})\/(move|status)$/i)) && m === 'POST') return x[2] === 'move' ? moveClass(x[1], body) : setClassStatus(x[1], body);

  if (path === '/api/coach/clients') return m === 'GET' ? listClients(url) : m === 'POST' ? addClient(body) : null;
  if ((x = path.match(/^\/api\/coach\/clients\/([0-9a-f-]{36})(?:\/(archive|restore|link|payments|packages|membership))?$/i))) {
    const id = x[1], action = x[2];
    if (!action) return m === 'GET' ? getClient(id) : m === 'POST' ? editClient(id, body) : null;
    if (m !== 'POST') return null;
    if (action === 'payments') return logPayment(id, body);
    if (action === 'packages') return newPackage(id, body);
    if (action === 'membership') return renewMembership(id, body);
    if (action === 'archive') return setArchived(id, true);
    if (action === 'restore') return setArchived(id, false);
    if (action === 'link') {
      const c = (await sql`SELECT user_id FROM clients WHERE id = ${id}`)[0];
      if (!c) return bad('not_found', 404);
      // A trainee who has not set up yet gets a fresh setup link; one with a login gets a reset link.
      const kind = c.user_id ? 'reset' : 'setup';
      return json({ kind, path: await createInvite(id, kind) });
    }
  }
  return null;
}
