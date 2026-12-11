// Thin SQL layer. In production it talks to a Postgres database (Neon) through DATABASE_URL;
// tests and the local demo inject an in-memory PGlite instead.
export type Sql = (strings: TemplateStringsArray, ...values: unknown[]) => Promise<any[]>;

let injected: Sql | null = null;
export function setSql(s: Sql | null) { injected = s; }

let cached: Sql | null = null;
export async function sql(strings: TemplateStringsArray, ...values: unknown[]): Promise<any[]> {
  if (injected) return injected(strings, ...values);
  if (!cached) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error('DATABASE_URL is not set');
    const { neon } = await import('@neondatabase/serverless');
    const db: any = neon(url);
    cached = async (s, ...v) => {
      const r = await db(s, ...v);
      return Array.isArray(r) ? r : (r?.rows ?? []);
    };
  }
  return cached(strings, ...values);
}
