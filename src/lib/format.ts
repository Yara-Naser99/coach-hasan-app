import type { Lang } from './i18n';
const TZ = 'Asia/Hebron';

export const SYMBOL: Record<string, string> = { ILS: '₪', USD: '$' };
export function money(minor: number, currency: string) {
  const v = minor / 100;
  return SYMBOL[currency] + v.toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2 });
}
export function toMinor(input: string): number | null {
  const s = input.replace(/[,\s]/g, '').replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  return Math.round(parseFloat(s) * 100);
}
export const fromMinor = (m: number) => String(m / 100);

/** ISO yyyy-mm-dd -> dd/mm/yyyy (or dd/mm) */
export function dmy(iso: string, withYear = true) { const [y, m, d] = iso.split('-'); return withYear ? `${d}/${m}/${y}` : `${d}/${m}`; }
/** dd/mm/yyyy -> ISO, or null */
export function parseDmy(s: string): string | null {
  const m = s.trim().replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (!m) return null;
  const iso = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  const d = new Date(iso + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso ? iso : null;
}
export const todayIso = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());
export function addDaysIso(iso: string, days: number) { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); }
export function addMonthIso(iso: string) { const d = new Date(iso + 'T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() + 1); return d.toISOString().slice(0, 10); }

/** "Tue 08/12 · 4:00 pm"  /  "الثلاثاء 08/12 · 4:00 م" */
export function classWhen(iso: string, lang: Lang) {
  const d = new Date(iso);
  const wd = new Intl.DateTimeFormat(lang === 'ar' ? 'ar' : 'en-GB', { weekday: lang === 'ar' ? 'long' : 'short', timeZone: TZ, numberingSystem: 'latn' } as any).format(d);
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: '2-digit', timeZone: TZ }).formatToParts(d).map((x) => [x.type, x.value]));
  let t = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: TZ }).format(d).toLowerCase();
  if (lang === 'ar') t = t.replace('pm', 'م').replace('am', 'ص');
  return `${wd} ${p.day}/${p.month} · ${t}`;
}

/** "9 days" with Arabic plural rules */
export function daysText(n: number, lang: Lang) {
  if (lang === 'en') return `${n} ${n === 1 ? 'day' : 'days'}`;
  if (n === 1) return 'يوم';
  if (n === 2) return 'يومان';
  return n >= 3 && n <= 10 ? `${n} أيام` : `${n} يوماً`;
}

export const firstName = (name: string) => name.trim().split(/\s+/)[0];

export const COUNTRIES = [
  { cc: '970', label: '🇵🇸 +970' }, { cc: '972', label: '🇮🇱 +972' }, { cc: '962', label: '🇯🇴 +962' }, { cc: '20', label: '🇪🇬 +20' },
  { cc: '966', label: '🇸🇦 +966' }, { cc: '971', label: '🇦🇪 +971' }, { cc: '961', label: '🇱🇧 +961' }, { cc: '963', label: '🇸🇾 +963' },
  { cc: '964', label: '🇮🇶 +964' }, { cc: '965', label: '🇰🇼 +965' }, { cc: '974', label: '🇶🇦 +974' }, { cc: '968', label: '🇴🇲 +968' },
  { cc: '212', label: '🇲🇦 +212' }, { cc: '213', label: '🇩🇿 +213' }, { cc: '216', label: '🇹🇳 +216' }, { cc: '90', label: '🇹🇷 +90' },
  { cc: '44', label: '🇬🇧 +44' }, { cc: '49', label: '🇩🇪 +49' }, { cc: '33', label: '🇫🇷 +33' }, { cc: '1', label: '🇺🇸 +1' },
];
export const buildPhone = (cc: string, national: string) => cc + national.replace(/\D/g, '').replace(/^0+/, '');
export function splitPhone(full: string) {
  const hit = [...COUNTRIES].sort((a, b) => b.cc.length - a.cc.length).find((c) => full.startsWith(c.cc));
  return hit ? { cc: hit.cc, national: full.slice(hit.cc.length) } : { cc: '970', national: full };
}
export function whatsapp(phone: string, message: string) { return `https://wa.me/${phone}?text=${encodeURIComponent(message)}`; }
