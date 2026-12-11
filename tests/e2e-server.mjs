// Local-only: serves dist/ + the API on PGlite, with a coach and one setup invite, for browser checks.
import http from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { extname, join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { setSql, sql } from '../server/db.ts';
import { handle } from '../server/handlers.ts';
import { sha256 } from '../server/auth.ts';
import { seedDemo } from '../server/demo.ts';

const db = new PGlite();
for (const f of ['0001_init.sql', '0002_settings.sql']) await db.exec(readFileSync(new URL('../netlify/database/migrations/' + f, import.meta.url), 'utf8'));
setSql(async (s, ...v) => (await db.sql(s, ...v)).rows);
await seedDemo(sql); // coach hasan / coachpass1, trainees bara and tariq / demo1234, setup links /setup/setup-3 .. setup-5
const mk = async (name, lang, token, hours) => {
  const c = await sql`INSERT INTO clients (name, lang, archived_at) VALUES (${name}, ${lang}, now()) RETURNING id`;
  await sql`INSERT INTO invites (client_id, kind, token_hash, expires_at) VALUES (${c[0].id}, 'setup', ${sha256(token)}, now() + ${hours + ' hours'}::interval)`;
};
await mk("Bara' Shweiki", 'en', 'good-en', 24); await mk('براء شويكي', 'ar', 'good-ar', 24); await mk('Old', 'en', 'old', -2);
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webmanifest': 'application/json' };
http.createServer(async (rq, rs) => {
  if (rq.url.startsWith('/api/')) {
    const chunks = []; for await (const c of rq) chunks.push(c);
    const body = chunks.length ? Buffer.concat(chunks) : undefined;
    const r = await handle(new Request('http://localhost:8888' + rq.url, { method: rq.method, headers: rq.headers, body: ['GET', 'HEAD'].includes(rq.method) ? undefined : body }));
    const h = {}; r.headers.forEach((v, k) => (h[k] = v));
    const sc = r.headers.get('set-cookie'); if (sc) h['set-cookie'] = sc.replace('; Secure', '');
    rs.writeHead(r.status, h); return rs.end(Buffer.from(await r.arrayBuffer()));
  }
  let p = join('dist', rq.url.split('?')[0]); if (!existsSync(p) || p === 'dist/') p = 'dist/index.html';
  rs.writeHead(200, { 'content-type': types[extname(p)] ?? 'application/octet-stream' }); rs.end(readFileSync(p));
}).listen(8899, () => console.log('up'));
