import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Navigate, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { api } from '../lib/api';
import { useI18n, type Key } from '../lib/i18n';
import { addMonthIso, daysText, dmy, money, todayIso } from '../lib/format';
import { Header, Sheet, Skel, useToast } from '../coach/common';
import { Splash } from '../pages/Splash';

const errText = (t: (k: Key) => string, code: string) => t(('err_' + code) as Key) || t('generic');
const NAV: { to: string; key: Key; icon: ReactNode }[] = [
  { to: '/home', key: 'navHome', icon: <path d="M4 11l8-7 8 7v9a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z" /> },
  { to: '/classes', key: 'navClasses', icon: <><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M3 10h18M8 3v4M16 3v4" /></> },
  { to: '/payments', key: 'navPayments', icon: <><rect x="3" y="6" width="18" height="13" rx="3" /><path d="M3 11h18M7 15h3" /></> },
];

export function ClientLayout() {
  const { t, setLang } = useI18n();
  const [ok, setOk] = useState<boolean | null>(null);
  useEffect(() => { api('/api/auth/me').then((r) => setOk(r.ok && r.data.role === 'client')); }, []);
  if (ok === false) return <Navigate to="/login" replace />;
  if (ok === null) return <Splash />;
  return (
    <div className="coach">
      <Outlet />
      <nav className="nav">
        {NAV.map((n) => (
          <NavLink key={n.to} to={n.to} className={({ isActive }) => (isActive ? 'on' : '')}>
            <svg className="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{n.icon}</svg>{t(n.key)}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}

function useLoad<T>(path: string) {
  const [data, setData] = useState<T | null>(null); const [err, setErr] = useState(false);
  const load = useCallback(() => { api(path).then((r) => (r.ok ? (setData(r.data), setErr(false)) : setErr(true))); }, [path]);
  useEffect(load, [load]);
  return { data, err, reload: load };
}
const Failed = ({ onRetry }: { onRetry: () => void }) => { const { t } = useI18n(); return <div className="cmain"><p className="mutc">{t('cLoadErr')}</p><button className="b2" onClick={onRetry}>{t('cRetry')}</button></div>; };
const st = (s: string) => ({ scheduled: 'stScheduled', pending: 'stPending', completed: 'stCompleted', cancelled: 'stCancelled' } as Record<string, Key>)[s];

// Local wall-clock text for a class (day + time are already in the gym's timezone)
function wall(c: { day: string; time: string }, lang: 'en' | 'ar') {
  const [y, m, d] = c.day.split('-').map(Number); const [hh, mm] = c.time.split(':').map(Number);
  const wd = new Intl.DateTimeFormat(lang === 'ar' ? 'ar' : 'en-GB', { weekday: lang === 'ar' ? 'long' : 'short', timeZone: 'UTC', numberingSystem: 'latn' } as any).format(new Date(Date.UTC(y, m - 1, d)));
  let h = hh % 12 || 12; let suf = hh < 12 ? 'am' : 'pm'; if (lang === 'ar') suf = hh < 12 ? 'ص' : 'م';
  return `${wd} ${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')} · ${h}:${String(mm).padStart(2, '0')} ${suf}`;
}

function ConfirmCard({ k, onDone }: { k: any; onDone: () => void }) {
  const { t, lang } = useI18n(); const toast = useToast(); const [busy, setBusy] = useState(false);
  async function go() { setBusy(true); const r = await api(`/api/client/classes/${k.id}/confirm`, {}); setBusy(false); if (r.ok) { toast(t('cConfirmed')); onDone(); } else toast(errText(t, r.data.error)); }
  return (
    <div className="card2 alert">
      <div className="row"><div><b>{wall(k, lang)}</b><p className="mutc">{t('cDidHappen')} {t('cAutoIn', { h: k.auto_in_hours })}</p></div>
        <button className="b2 pri" disabled={busy} onClick={go}>{t('cConfirm')}</button></div>
    </div>
  );
}

export function Home() {
  const { t, lang } = useI18n(); const { data: d, err, reload } = useLoad<any>('/api/client/home');
  const [renew, setRenew] = useState(false); const [guide, setGuide] = useState(false); const nav = useNavigate();
  if (err) return <><Header title={t('navHome')} /><Failed onRetry={reload} /></>;
  if (!d) return <><Header title={t('navHome')} /><div className="cmain"><Skel /></div></>;
  const m = d.membership, p = d.package;
  const expired = m && (m.kind === 'monthly' ? m.days_left < 0 : m.entries_used >= m.entries_total);
  const gymLine = !m ? t('cGymNone') : m.kind === 'entries' ? t('cGymEntries', { g: m.gym_name ?? '', n: Math.max(0, m.entries_total - m.entries_used) }) : expired ? t('cGymEnded', { g: m.gym_name ?? '', d: dmy(m.ends, false) }) : t('cGymEnds', { g: m.gym_name ?? '', d: dmy(m.ends, false) });
  return (
    <>
      <Header title={t('navHome')} />
      <div className="cmain">
        {d.pending.map((k: any) => <ConfirmCard key={k.id} k={k} onDone={reload} />)}
        <div className="card2 glow"><p className="lbl">{t('cYourPackage')}</p>
          {p ? <p className="big">{t('cPkgLeft', { l: p.left, t: p.total })}</p> : <p className="mutc">{t('cNoPackage')}</p>}</div>
        <div className="card2"><div className="row"><div><p className="lbl">{t('cGym')}</p><p><b>{gymLine}</b>{m?.kind === 'monthly' && !expired && m.days_left <= 7 ? <span className="tag warn" style={{ marginInlineStart: 8 }}>{daysText(m.days_left, lang)}</span> : null}</p></div>
          {m && (m.kind === 'monthly' ? <button className={'b2' + (expired || m.days_left <= 7 ? ' pri' : '')} onClick={() => setRenew(true)}>{t('renew')}</button> : null)}</div>
          {m?.kind === 'entries' && <p className="mutc">{t('cRenewEntriesNote')}</p>}</div>
        <div className="card2"><h2 className="lbl">{t('cUpcoming')}</h2>
          {d.upcoming.length === 0 && <p className="mutc">{t('cNoUpcoming')}</p>}
          {d.upcoming.map((k: any, i: number) => <div className="row" key={k.id}><div>{i === 0 ? <b>{wall(k, lang)}</b> : <span>{wall(k, lang)}</span>}{i === 0 && <p className="mutc">{t('cNextClass')}</p>}</div></div>)}</div>
        {p && <div className="card2"><h2 className="lbl">{t('cPay')}</h2>
          <div className="row"><span>{t('cPaidAmt')} <b>{money(p.paid_minor, 'ILS')}</b></span><span>{t('cRemaining')} <b>{money(p.owed_minor, 'ILS')}</b></span></div>
          {d.last_payment && <p className="mutc">{t('cLastPay', { a: money(d.last_payment.amount_minor, 'ILS'), d: dmy(d.last_payment.paid_on, false) })}</p>}</div>}
        <div className="card2"><p className="mutc">{t('cInstallHint')}</p><button className="b2" onClick={() => setGuide(true)}>{t('cShowHow')}</button></div>
        <button className="b2" style={{ flex: 'none' }} onClick={async () => { await api('/api/auth/logout', {}); nav('/login', { replace: true }); }}>{t('logOut')}</button>
      </div>
      {guide && <InstallSheet onClose={() => setGuide(false)} />}
      {renew && m && <RenewSelf start={m.kind === 'monthly' && m.ends && m.ends > todayIso() ? m.ends : todayIso()} onClose={() => setRenew(false)} onSaved={() => { setRenew(false); reload(); }} />}
    </>
  );
}

function RenewSelf({ start, onClose, onSaved }: { start: string; onClose: () => void; onSaved: () => void }) {
  const { t } = useI18n(); const toast = useToast();
  const [ends, setEnds] = useState(addMonthIso(start)); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  async function save(e: FormEvent) { e.preventDefault(); setErr(''); setBusy(true); const r = await api('/api/client/membership', { kind: 'monthly', ends_on: ends }); setBusy(false); if (r.ok) { toast(t('membershipRenewed')); onSaved(); } else setErr(errText(t, r.data.error)); }
  return (
    <Sheet onClose={onClose}><form onSubmit={save} style={{ display: 'contents' }}>
      <div className="row"><h2 className="stitle">{t('cGym')}</h2><button type="button" className="scancel" onClick={onClose}>{t('cancel')}</button></div>
      <div className="fld2"><label htmlFor="ne">{t('newEnd')}</label><input id="ne" type="date" className="in2" value={ends} onChange={(e) => setEnds(e.target.value)} dir="ltr" required /></div>
      {err && <div className="err" role="alert">{err}</div>}
      <button className="b2 pri" disabled={busy}>{t('cRenewGym')}</button>
    </form></Sheet>
  );
}

function InstallSheet({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const steps: [Key, Key][] = [['cStep1', 'cStep1d'], ['cStep2', 'cStep2d'], ['cStep3', 'cStep3d']];
  return (
    <Sheet onClose={onClose}>
      <div className="row"><h2 className="stitle">{t('cInstallTitle')}</h2><button className="scancel" onClick={onClose}>{t('close')}</button></div>
      <p className="mutc">{t('cInstallIntro')}</p>
      {steps.map(([a, b], i) => <div className="step" key={a}><b className="n">{i + 1}</b><div><b>{t(a)}</b><p className="mutc">{t(b)}</p></div></div>)}
      <button className="b2 pri" onClick={onClose}>{t('cGotIt')}</button>
    </Sheet>
  );
}

export function Classes() {
  const { t, lang } = useI18n(); const { data: d, err, reload } = useLoad<any>('/api/client/classes');
  if (err) return <><Header title={t('navClasses')} /><Failed onRetry={reload} /></>;
  if (!d) return <><Header title={t('navClasses')} /><div className="cmain"><Skel /></div></>;
  const p = d.package;
  return (
    <>
      <Header title={t('navClasses')} />
      <div className="cmain">
        {p && <div className="card2 glow"><div className="row"><p className="lbl">{t('cPackageName', { n: p.total })}</p><b>{t('cPackageGiven', { g: p.given, t: p.total })}</b></div>
          <div className="bar"><i style={{ width: `${Math.min(100, (p.given / p.total) * 100)}%` }} /></div></div>}
        <h2 className="lbl">{t('cUpcomingN', { n: d.upcoming.length })}</h2>
        {d.upcoming.length === 0 && <p className="mutc">{t('cNoUpcoming')}</p>}
        {d.upcoming.map((k: any) => <div className="card2" key={k.id}><b>{wall(k, lang)}</b>{k.gym_name && <p className="mutc">{k.gym_name}</p>}</div>)}
        {d.upcoming.length > 0 && <p className="mutc">{t('cChangeMsg')}</p>}
        <h2 className="lbl">{t('cPast')}</h2>
        {d.past.length === 0 && <p className="mutc">{t('cNoPast')}</p>}
        {d.past.length > 0 && <div className="card2">{d.past.map((k: any) => k.status === 'pending'
          ? <ConfirmRow key={k.id} k={k} onDone={reload} />
          : <div className="row" key={k.id}><span>{wall(k, lang)}</span><span className="tag">{t(st(k.status))}</span></div>)}</div>}
      </div>
    </>
  );
}
function ConfirmRow({ k, onDone }: { k: any; onDone: () => void }) {
  const { t, lang } = useI18n(); const toast = useToast(); const [busy, setBusy] = useState(false);
  async function go() { setBusy(true); const r = await api(`/api/client/classes/${k.id}/confirm`, {}); setBusy(false); if (r.ok) { toast(t('cConfirmed')); onDone(); } else toast(errText(t, r.data.error)); }
  return <div className="row"><div><b>{wall(k, lang)}</b><p className="mutc">{t('cAutoIn', { h: k.auto_in_hours })}</p></div><button className="b2 pri" disabled={busy} onClick={go}>{t('cConfirm')}</button></div>;
}

export function Payments() {
  const { t } = useI18n(); const { data: d, err, reload } = useLoad<any>('/api/client/payments');
  if (err) return <><Header title={t('navPayments')} /><Failed onRetry={reload} /></>;
  if (!d) return <><Header title={t('navPayments')} /><div className="cmain"><Skel /></div></>;
  const p = d.package;
  return (
    <>
      <Header title={t('navPayments')} />
      <div className="cmain">
        {p ? <div className="card2 glow"><div className="row"><div><p className="lbl">{t('cPaidAmt')}</p><p className="big">{money(p.paid_minor, 'ILS')}</p></div><div><p className="lbl">{t('cRemaining')}</p><p className="big">{money(p.owed_minor, 'ILS')}</p></div></div>
          <div className="bar"><i style={{ width: `${p.price_minor ? Math.min(100, (p.paid_minor / p.price_minor) * 100) : 0}%` }} /></div>
          <p className="mutc">{t('cPaidOf', { p: money(p.paid_minor, 'ILS'), a: money(p.price_minor, 'ILS'), n: p.total })}</p></div>
          : <p className="mutc">{t('cNoPackage')}</p>}
        <div className="card2"><h2 className="lbl">{t('cLog')}</h2>
          {d.log.length === 0 && <p className="mutc">{t('cNoPayments')}</p>}
          {d.log.map((l: any) => <div className="row" key={l.id}><div><b>{money(l.amount_minor, 'ILS')}</b><p className="mutc">{t('cLoggedBy', { d: dmy(l.paid_on, false) })}</p></div></div>)}</div>
      </div>
    </>
  );
}
