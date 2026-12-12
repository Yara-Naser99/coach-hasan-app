// The trainee's own API: everything here is scoped to the signed-in trainee's record.
import { sql } from './db.ts';
import { currentUser } from './session.ts';
import { APP_TZ, CLIENT_SELECT, CLIENT_FROM, raw, shape, json, bad, finishClass, autoConfirmDue, renewMembership } from './coach.ts';

const DAY = `to_char(cl.starts_at AT TIME ZONE '${APP_TZ}', 'YYYY-MM-DD')`;
const TIME = `to_char(cl.starts_at AT TIME ZONE '${APP_TZ}', 'HH24:MI')`;
const STATUS = `CASE WHEN cl.status = 'scheduled' AND cl.starts_at < now() THEN 'pending' ELSE cl.status END`;

async function autoHours() { return Number((await sql`SELECT value FROM settings WHERE key = 'auto_confirm_hours'`)[0]?.value ?? 48); }

async function classRows(clientId: string, where: string, order: string, limit: number) {
  const hrs = await autoHours();
  const rows = await raw(`SELECT cl.id, ${DAY} AS day, ${TIME} AS time, ${STATUS} AS status, g.name AS gym_name,
      GREATEST(0, ceil(extract(epoch FROM (cl.starts_at + ($2 || ' hours')::interval - now())) / 3600))::int AS auto_in_hours
    FROM classes cl LEFT JOIN gyms g ON g.id = cl.gym_id WHERE cl.client_id = $1 AND ${where} ORDER BY cl.starts_at ${order} LIMIT ${limit}`, [clientId, String(hrs)]);
  return rows;
}

async function home(c: any) {
  const pending = await classRows(c.id, `cl.status = 'scheduled' AND cl.starts_at < now()`, 'ASC', 5);
  const upcoming = await classRows(c.id, `cl.status = 'scheduled' AND cl.starts_at >= now()`, 'ASC', 3);
  const last = (await raw(`SELECT amount_minor, paid_on::text AS paid_on FROM payments WHERE client_id = $1 AND voided_at IS NULL ORDER BY paid_on DESC, created_at DESC LIMIT 1`, [c.id]))[0] ?? null;
  return json({
    name: c.name, lang: c.lang, archived: c.archived,
    package: c.package_id ? { name: c.package_name, total: c.classes_total, left: c.classes_left, price_minor: c.price_minor, paid_minor: c.paid_minor, owed_minor: c.owed_minor } : null,
    membership: c.membership_kind ? { kind: c.membership_kind, gym_name: c.gym_name, starts: c.membership_starts, ends: c.membership_ends, days_left: c.membership_days_left, entries_total: c.entries_total, entries_used: c.entries_used } : null,
    pending, upcoming, last_payment: last,
  });
}

async function classes(c: any) {
  const upcoming = await classRows(c.id, `cl.status = 'scheduled' AND cl.starts_at >= now()`, 'ASC', 50);
  const past = await classRows(c.id, `NOT (cl.status = 'scheduled' AND cl.starts_at >= now()) AND cl.status <> 'cancelled'`, 'DESC', 50);
  return json({ package: c.package_id ? { name: c.package_name, total: c.classes_total, given: c.classes_used } : null, upcoming, past });
}

async function payments(c: any) {
  const log = await raw(`SELECT id, amount_minor, paid_on::text AS paid_on FROM payments WHERE client_id = $1 AND voided_at IS NULL ORDER BY paid_on DESC, created_at DESC`, [c.id]);
  return json({ package: c.package_id ? { name: c.package_name, total: c.classes_total, price_minor: c.price_minor, paid_minor: c.paid_minor, owed_minor: c.owed_minor } : null, log });
}

async function confirmClass(c: any, id: string) {
  const k = (await raw(`SELECT id, client_id, status, starts_at > now() AS future FROM classes WHERE id = $1 AND client_id = $2`, [id, c.id]))[0];
  if (!k) return bad('not_found', 404);
  if (k.status !== 'scheduled') return bad('class_closed');
  if (k.future) return bad('class_not_started');
  await finishClass(k, 'completed', 'client');
  return json({ ok: true });
}

export async function clientRoutes(req: Request, path: string, body: any): Promise<Response | null> {
  const user = await currentUser(req);
  if (!user || user.role !== 'client') return bad('forbidden', 403);
  await autoConfirmDue();
  const row = (await raw(`SELECT ${CLIENT_SELECT} ${CLIENT_FROM} WHERE c.user_id = $2`, [APP_TZ, user.id]))[0];
  if (!row) return bad('not_found', 404);
  const c = shape(row);
  const m = req.method; let x: RegExpMatchArray | null;
  if (path === '/api/client/home' && m === 'GET') return home(c);
  if (path === '/api/client/classes' && m === 'GET') return classes(c);
  if (path === '/api/client/payments' && m === 'GET') return payments(c);
  if ((x = path.match(/^\/api\/client\/classes\/([0-9a-f-]{36})\/confirm$/i)) && m === 'POST') return confirmClass(c, x[1]);
  if (path === '/api/client/membership' && m === 'POST') {
    if (c.archived) return bad('forbidden', 403);
    if (body.kind !== 'monthly') return bad('kind_invalid'); // entries are renewed by the coach
    return renewMembership(c.id, { kind: 'monthly', ends_on: body.ends_on }, 'client');
  }
  return null;
}
