import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { Navigate, NavLink, Outlet, useLocation } from 'react-router-dom';
import { api } from '../lib/api';
import { useI18n, type Key } from '../lib/i18n';

export const GlobeToggle = () => {
  const { lang, setLang, t } = useI18n();
  return (
    <button className="tog" onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')} aria-label="EN / ع">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18" /></svg>
      {t('toggle')}
    </button>
  );
};

export function Header({ title, left }: { title?: string; left?: ReactNode }) {
  return <div className="ctop">{left ?? <h1>{title}</h1>}<GlobeToggle /></div>;
}


const NAV: { to: string; key: Key; icon: ReactNode }[] = [
  { to: '/coach/schedule', key: 'navSchedule', icon: <><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M3 10h18M8 3v4M16 3v4" /></> },
  { to: '/coach/clients', key: 'navClients', icon: <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c0-3.6 3-6 6.5-6s6.5 2.4 6.5 6" /><circle cx="17.5" cy="9" r="2.5" /><path d="M17.5 14c2.6 0 4 1.9 4 4.5" /></> },
  { to: '/coach/stats', key: 'navStats', icon: <path d="M5 20V11M12 20V4M19 20v-6" /> },
  { to: '/coach/settings', key: 'navSettings', icon: <><path d="M4 7h10M18 7h2M4 17h2M10 17h10" /><circle cx="16" cy="7" r="2" /><circle cx="8" cy="17" r="2" /></> },
];

export function CoachLayout() {
  const { t } = useI18n();
  const [ok, setOk] = useState<boolean | null>(null);
  const { pathname } = useLocation();
  const bare = /\/clients\/new$|\/edit$/.test(pathname);
  useEffect(() => { api('/api/auth/me').then((r) => setOk(r.ok && r.data.role === 'coach')); }, []);
  if (ok === false) return <Navigate to="/coach/login" replace />;
  if (ok === null) return null;
  return (
    <div className="coach">
      <Outlet />
      {!bare && <nav className="nav">
        {NAV.map((n) => (
          <NavLink key={n.to} to={n.to} className={({ isActive }) => (isActive ? 'on' : '')}>
            <svg className="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{n.icon}</svg>{t(n.key)}
          </NavLink>
        ))}
      </nav>}
    </div>
  );
}

export const Skel = () => <>{[0, 1, 2].map((i) => <div key={i} className="skel" />)}</>;

export function Placeholder({ title, text }: { title: Key; text: Key }) {
  const { t } = useI18n();
  return <><Header title={t(title)} /><div className="cmain"><p className="mutc">{t(text)}</p></div></>;
}

export function Sheet({ children, onClose }: { children: ReactNode; onClose?: () => void }) {
  return <><div className="dim" onClick={onClose} /><div className="sheet" role="dialog" aria-modal="true"><div className="grab" />{children}</div></>;
}

/** Copy text; falls back to a hidden textarea on browsers without the clipboard API. */
export async function copyText(text: string) {
  try { await navigator.clipboard.writeText(text); return true; } catch {
    const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select();
    const ok = document.execCommand('copy'); ta.remove(); return ok;
  }
}

const ToastCtx = createContext<(m: string) => void>(() => {});
export const useToast = () => useContext(ToastCtx);
export function ToastProvider({ children }: { children: ReactNode }) {
  const [m, setM] = useState('');
  const show = (x: string) => { setM(x); setTimeout(() => setM(''), 1800); };
  return <ToastCtx.Provider value={show}>{children}{m && <div className="toast" role="status">{m}</div>}</ToastCtx.Provider>;
}

export type Client = {
  id: string; name: string; phone: string; lang: 'ar' | 'en'; currency: string; bookable: number; classes_booked: number; gym_id: string; gym_name: string;
  has_login: boolean; username: string | null; package_id: string | null; classes_total: number; classes_left: number | null; price_minor: number;
  paid_minor: number; owed_minor: number; has_payments?: boolean; package_name: string | null; membership_kind: string | null;
  membership_starts: string | null; membership_ends: string | null; membership_days_left: number | null;
  entries_total: number | null; entries_used: number | null; entry_rule: 'class_completed' | 'coach_marks' | null; last_entry_on: string | null;
  payments?: { id: string; amount_minor: number; paid_on: string }[]; classes?: { id: string; starts_at: string; status: string }[];
};
export type Settings = {
  auto_confirm_hours: number;
  gyms: { id: string; name: string; active: boolean }[];
  package_types: { id: string; name: string; classes: number; price_minor: number; active: boolean }[];
};
