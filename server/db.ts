// Thin SQL layer. In production it uses Netlify Database; tests inject PGlite.
export type Sql = (strings: TemplateStringsArray, ...values: unknown[]) => Promise<any[]>;

let injected: Sql | null = null;
export function setSql(s: Sql | null) { injected = s; }

let cached: Sql | null = null;
export async function sql(strings: TemplateStringsArray, ...values: unknown[]): Promise<any[]> {
  if (injected) return injected(strings, ...values);
  if (!cached) {
    const { getDatabase } = await import('@netlify/database');
    const db: any = getDatabase();
    cached = async (s, ...v) => {
      const r = await db.sql(s, ...v);
      return Array.isArray(r) ? r : (r?.rows ?? []);
    };
  }
  return cached(strings, ...values);
}
