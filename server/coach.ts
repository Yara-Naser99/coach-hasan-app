import { sql } from './db.ts';
import { newToken, sha256 } from './auth.ts';
import { currentUser } from './session.ts';

export const APP_TZ = 'Asia/Hebron';
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const bad = (error: string, status = 400) => json({ error }, status);
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f-]{36}$/i;
const intIn = (v: unknown, min: number, max: number) => Number.isInteger(v) && (v as number) >= min && (v as number) <= max;
const text = (v: unknown, max: number) => { const s = String(v ?? '').trim(); return s && s.length <= max ? s : null; };
const validDate = (s: unknown) => typeof s === 'string' && ISO.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z')) && new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s;

const CLIENT_SELECT = `
  c.id, c.name, c.phone, c.lang, c.currency, c.gym_id, g.name AS gym_name, g.logo_url,
  (c.archived_at IS NOT NULL) AS archived, to_char(c.archived_at AT TIME ZONE $1, 'YYYY-MM-DD') AS archived_on, (c.user_id IS NOT NULL) AS has_login, u.username,
  p.id AS package_id, p.classes_total, p.price_minor, p.valid_until::text AS valid_until, p.starts_on::text AS package_starts,
  pt.name AS package_name,
  COALESCE((SELECT sum(amount_minor) FROM payments pay WHERE pay.package_id = p.id AND pay.voided_at IS NULL), 0)::int AS paid_minor,
  (SELECT count(*) FROM classes cl WHERE cl.package_id = p.id AND cl.status IN ('completed','cancelled','no_show'))::int AS classes_used,
  m.id AS membership_id, m.kind AS membership_kind, m.starts_on::text AS membership_starts, m.ends_on::text AS membership_ends,
  m.entries_total, m.entries_used,
  (m.ends_on - (now() AT TIME ZONE $1)::date)::int AS membership_days_left`;
const CLIENT_FROM = `
  FROM clients c
  LEFT JOIN gyms g ON g.id = c.gym_id
  LEFT JOIN users u ON u.id = c.user_id
  LEFT JOIN LATERAL (SELECT * FROM packages WHERE client_id = c.id ORDER BY (starts_on > (now() AT TIME ZONE $1)::date), starts_on DESC, created_at DESC LIMIT 1) p ON true
  LEFT JOIN package_types pt ON pt.id = p.type_id
  LEFT JOIN LATERAL (SELECT * FROM memberships WHERE client_id = c.id ORDER BY created_at DESC LIMIT 1) m ON true`;

// Runs a hand-built query through the tagged-template layer.
async function raw(query: string, params: unknown[]) {
  const parts = query.split(/\$\d+/);
  const order = [...query.matchAll(/\$(\d+)/g)].map((m) => Number(m[1]) - 1);
  const strings = Object.assign([...parts], { raw: [...parts] }) as unknown as TemplateStringsArray;
  return sql(strings, ...order.map((i) => params[i]));
}

function shape(r: any) {
  const left = r.package_id ? r.classes_total - r.classes_used : null;
  return { ...r, classes_left: left, owed_minor: r.package_id ? Math.max(0, r.price_minor - r.paid_minor) : 0 };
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
  const classes = await sql`SELECT id, starts_at, status FROM classes WHERE client_id = ${id} ORDER BY starts_at DESC LIMIT 10`;
  const next = (await raw(`SELECT p.classes_total, p.starts_on::text AS starts_on, pt.name FROM packages p LEFT JOIN package_types pt ON pt.id = p.type_id WHERE p.client_id = $1 AND p.starts_on > ${TODAY} ORDER BY p.starts_on LIMIT 1`, [id]))[0] ?? null;
  return json({ ...shape(rows[0]), payments, classes, next_package: next });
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
  if (!['ILS', 'USD'].includes(b.currency)) return bad('currency_invalid');
  if (!UUID.test(b.gym_id ?? '') || !UUID.test(b.package_type_id ?? '')) return bad('choice_required');
  if (!intIn(b.price_minor, 0, 100_000_000) || !intIn(b.first_payment_minor, 0, 100_000_000)) return bad('amount_invalid');
  if (b.first_payment_minor > b.price_minor) return bad('payment_exceeds_price');
  if (!validDate(b.membership_starts) || !validDate(b.membership_ends) || b.membership_ends <= b.membership_starts) return bad('dates_invalid');
  const gym = (await sql`SELECT id FROM gyms WHERE id = ${b.gym_id} AND active`)[0];
  const type = (await sql`SELECT id, name, classes, valid_days FROM package_types WHERE id = ${b.package_type_id} AND active`)[0];
  if (!gym || !type) return bad('choice_invalid');

  const created = await sql`INSERT INTO clients (name, phone, lang, currency, gym_id) VALUES (${name}, ${phone}, ${b.lang}, ${b.currency}, ${gym.id}) RETURNING id`;
  const id = created[0].id;
  try {
    const pkg = await sql`INSERT INTO packages (client_id, type_id, classes_total, price_minor, starts_on, valid_until)
      VALUES (${id}, ${type.id}, ${type.classes}, ${b.price_minor}, (now() AT TIME ZONE ${APP_TZ})::date, (now() AT TIME ZONE ${APP_TZ})::date + ${type.valid_days}::int) RETURNING id`;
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

const TODAY = `(now() AT TIME ZONE '${APP_TZ}')::date`;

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
  const type = (await sql`SELECT id, name, classes, valid_days FROM package_types WHERE id = ${b.package_type_id} AND active`)[0];
  if (!type) return bad('choice_invalid');

  // Classes left on a package that is still valid are kept: buying again adds to that package.
  const running = cur.package_id && cur.classes_total - cur.classes_used > 0
    && (await raw(`SELECT $1::date >= ${TODAY} AS ok`, [cur.valid_until]))[0].ok;
  if (running) {
    await sql`UPDATE packages SET classes_total = classes_total + ${type.classes}, price_minor = price_minor + ${b.price_minor},
      valid_until = valid_until + ${type.valid_days}::int WHERE id = ${cur.package_id}`;
    let payId: string | null = null;
    if (b.first_payment_minor > 0)
      payId = (await raw(`INSERT INTO payments (client_id, package_id, amount_minor, paid_on) VALUES ($1, $2, $3, ${TODAY}) RETURNING id`, [id, cur.package_id, b.first_payment_minor]))[0].id;
    await sql`INSERT INTO history (client_id, actor, kind, summary, details, undo) VALUES (${id}, 'coach', 'package_added', 'Package added',
      ${JSON.stringify({ package: type.name, classes_added: type.classes, price_minor: b.price_minor, first_payment_minor: b.first_payment_minor, extended: true })}::jsonb,
      ${JSON.stringify({ type: 'revert_extend', package_id: cur.package_id, classes: type.classes, price_minor: b.price_minor, days: type.valid_days, payment_id: payId })}::jsonb)`;
    return json({ id: cur.package_id, extended: true }, 201);
  }

  if (!validDate(b.starts_on)) return bad('dates_invalid');
  const pkg = await sql`INSERT INTO packages (client_id, type_id, classes_total, price_minor, starts_on, valid_until)
    VALUES (${id}, ${type.id}, ${type.classes}, ${b.price_minor}, ${b.starts_on}::date, ${b.starts_on}::date + ${type.valid_days}::int) RETURNING id`;
  if (b.first_payment_minor > 0)
    await sql`INSERT INTO payments (client_id, package_id, amount_minor, paid_on) VALUES (${id}, ${pkg[0].id}, ${b.first_payment_minor}, (now() AT TIME ZONE ${APP_TZ})::date)`;
  await sql`INSERT INTO history (client_id, actor, kind, summary, details, undo) VALUES (${id}, 'coach', 'package_started', 'New package',
    ${JSON.stringify({ package: type.name, price_minor: b.price_minor, first_payment_minor: b.first_payment_minor, starts_on: b.starts_on })}::jsonb, ${JSON.stringify({ type: 'remove_package', package_id: pkg[0].id })}::jsonb)`;
  return json({ id: pkg[0].id, extended: false }, 201);
}

async function editClient(id: string, b: any) {
  const name = text(b.name, 80), phone = parsePhone(b.phone);
  if (!name) return bad('name_required');
  if (!phone) return bad('phone_invalid');
  if (!['ILS', 'USD'].includes(b.currency)) return bad('currency_invalid');
  if (!UUID.test(b.gym_id ?? '')) return bad('choice_required');
  if (!(await sql`SELECT 1 FROM gyms WHERE id = ${b.gym_id}`).length) return bad('choice_invalid');
  const r = await sql`UPDATE clients SET name = ${name}, phone = ${phone}, currency = ${b.currency}, gym_id = ${b.gym_id} WHERE id = ${id} RETURNING id`;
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
  const types = await sql`SELECT id, name, classes, price_minor, valid_days, active FROM package_types ORDER BY name`;
  return json({ default_currency: s.default_currency, auto_confirm_hours: Number(s.auto_confirm_hours), gyms, package_types: types });
}

async function patchSettings(b: any) {
  if (b.default_currency !== undefined) {
    if (!['ILS', 'USD'].includes(b.default_currency)) return bad('currency_invalid');
    await sql`UPDATE settings SET value = ${b.default_currency} WHERE key = 'default_currency'`;
  }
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
  if (!intIn(b.classes, 1, 200) || !intIn(b.price_minor, 0, 100_000_000) || !intIn(b.valid_days, 1, 1000)) return bad('values_invalid');
  if (id) {
    const r = await sql`UPDATE package_types SET name = ${name}, classes = ${b.classes}, price_minor = ${b.price_minor}, valid_days = ${b.valid_days} WHERE id = ${id} RETURNING id`;
    return r.length ? json({ ok: true }) : bad('not_found', 404);
  }
  const r = await sql`INSERT INTO package_types (name, classes, price_minor, valid_days) VALUES (${name}, ${b.classes}, ${b.price_minor}, ${b.valid_days}) RETURNING id`;
  return json({ id: r[0].id }, 201);
}

export async function coachRoutes(req: Request, path: string, body: any): Promise<Response | null> {
  const user = await currentUser(req);
  if (!user || user.role !== 'coach') return bad('forbidden', 403);
  const m = req.method;
  const url = new URL(req.url);
  let x: RegExpMatchArray | null;

  if (path === '/api/coach/settings') return m === 'GET' ? settings() : m === 'POST' ? patchSettings(body) : null;
  if (path === '/api/coach/gyms' && m === 'POST') return saveGym(null, body);
  if ((x = path.match(/^\/api\/coach\/gyms\/([0-9a-f-]{36})$/i)) && m === 'POST') return saveGym(x[1], body);
  if (path === '/api/coach/package-types' && m === 'POST') return savePackageType(null, body);
  if ((x = path.match(/^\/api\/coach\/package-types\/([0-9a-f-]{36})$/i)) && m === 'POST') return savePackageType(x[1], body);

  if (path === '/api/coach/clients') return m === 'GET' ? listClients(url) : m === 'POST' ? addClient(body) : null;
  if ((x = path.match(/^\/api\/coach\/clients\/([0-9a-f-]{36})(?:\/(archive|restore|link|payments|packages))?$/i))) {
    const id = x[1], action = x[2];
    if (!action) return m === 'GET' ? getClient(id) : m === 'POST' ? editClient(id, body) : null;
    if (m !== 'POST') return null;
    if (action === 'payments') return logPayment(id, body);
    if (action === 'packages') return newPackage(id, body);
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
