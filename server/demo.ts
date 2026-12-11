// Sample data for testing: coach Hasan, two gyms, a package type and five trainees at different stages.
// Dates are relative to today so "9 days left" stays true whenever you seed.
import { hashPassword, sha256 } from './auth.ts';
import type { Sql } from './db.ts';

export const DEMO_COACH = { username: 'hasan', password: 'coachpass1' };
export const DEMO_TRAINEE_PASSWORD = 'demo1234';

export async function seedDemo(sql: Sql, tz = 'Asia/Hebron') {
  const coachHash = await hashPassword(DEMO_COACH.password);
  await sql`INSERT INTO users (role, username, password_hash, lang) VALUES ('coach', ${DEMO_COACH.username}, ${coachHash}, 'ar')
            ON CONFLICT (lower(username)) DO NOTHING`;
  const prime = (await sql`INSERT INTO gyms (name) VALUES ('Prime') RETURNING id`)[0].id;
  const ff = (await sql`INSERT INTO gyms (name) VALUES ('Fitness Factory') RETURNING id`)[0].id;
  const type = (await sql`INSERT INTO package_types (name, classes, price_minor) VALUES ('12-class package', 12, 120000) RETURNING id`)[0].id;
  const traineeHash = await hashPassword(DEMO_TRAINEE_PASSWORD);

  // name, lang, phone, gym, classes used, paid (₪), membership days left, login username (null = not set up yet)
  const people: [string, 'en' | 'ar', string, string, number, number, number, string | null][] = [
    ["Bara' Shweiki", 'en', '970591000001', prime, 5, 900, 9, 'bara'],
    ['طارق عواودة', 'ar', '970591000002', ff, 2, 1200, 24, 'tariq'],
    ['أبي شرار', 'ar', '970591000003', ff, 10, 600, 4, null],
    ['Yusuf Amer', 'en', '970591000004', prime, 7, 1200, 15, null],
    ['عامر أبو عجاج', 'ar', '970591000005', prime, 1, 1050, 28, null],
    ['Hamza Odeh', 'en', '970591000006', ff, 4, 1200, -3, null], // gym membership already expired, classes left
  ];
  for (const [name, lang, phone, gym, used, paid, daysLeft, username] of people) {
    let userId: string | null = null;
    if (username) userId = (await sql`INSERT INTO users (role, username, password_hash, lang) VALUES ('client', ${username}, ${traineeHash}, ${lang}) RETURNING id`)[0].id;
    const c = (await sql`INSERT INTO clients (user_id, name, phone, lang, currency, gym_id) VALUES (${userId}, ${name}, ${phone}, ${lang}, 'ILS', ${gym}) RETURNING id`)[0].id;
    const pkg = (await sql`INSERT INTO packages (client_id, type_id, classes_total, price_minor, starts_on)
      VALUES (${c}, ${type}, 12, 120000, (now() AT TIME ZONE ${tz})::date - 20) RETURNING id`)[0].id;
    if (paid > 0) {
      const first = Math.min(paid, 600);
      await sql`INSERT INTO payments (client_id, package_id, amount_minor, paid_on) VALUES (${c}, ${pkg}, ${first * 100}, (now() AT TIME ZONE ${tz})::date - 12)`;
      if (paid > first) await sql`INSERT INTO payments (client_id, package_id, amount_minor, paid_on) VALUES (${c}, ${pkg}, ${(paid - first) * 100}, (now() AT TIME ZONE ${tz})::date - 3)`;
    }
    await sql`INSERT INTO memberships (client_id, gym_id, kind, starts_on, ends_on)
      VALUES (${c}, ${gym}, 'monthly', (now() AT TIME ZONE ${tz})::date + ${daysLeft}::int - 30, (now() AT TIME ZONE ${tz})::date + ${daysLeft}::int)`;
    for (let i = 0; i < used; i++)
      await sql`INSERT INTO classes (client_id, package_id, gym_id, starts_at, status, confirmed_by, confirmed_at)
        VALUES (${c}, ${pkg}, ${gym}, now() - (${(used - i) * 2}::int || ' days')::interval, 'completed', 'coach', now())`;
    if (name.startsWith('Bara')) {
      await sql`INSERT INTO classes (client_id, package_id, gym_id, starts_at, status) VALUES (${c}, ${pkg}, ${gym}, now() - interval '5 days', 'pending')`;
      await sql`INSERT INTO classes (client_id, package_id, gym_id, starts_at, status) VALUES (${c}, ${pkg}, ${gym}, now() + interval '1 day', 'scheduled')`;
    }
    if (name.startsWith('Hamza')) await sql`INSERT INTO classes (client_id, package_id, gym_id, starts_at, status) VALUES (${c}, ${pkg}, ${gym}, now() + interval '2 days', 'scheduled')`;
    await sql`INSERT INTO history (client_id, actor, kind, summary) VALUES (${c}, 'coach', 'client_added', 'Client added')`;
    if (!username) {
      const token = 'setup-' + phone.slice(-1); // setup-3 (Obai), setup-4 (Yusuf), setup-5 (Amer), setup-6 (Hamza)
      await sql`INSERT INTO invites (client_id, kind, token_hash, expires_at) VALUES (${c}, 'setup', ${sha256(token)}, now() + interval '24 hours')`;
    }
  }
}
