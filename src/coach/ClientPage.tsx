import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { classWhen, dateOf, daysText, dmy, firstName, money } from '../lib/format';
import { Header, type Client, type Settings } from './common';
import { LinkSheet } from './Sheets';
import { PackageSheet, PaymentSheet, ReminderSheet, RenewSheet } from './ClientSheets';

const ST: Record<string, [string, string]> = { scheduled: ['stScheduled', ''], pending: ['stPending', 'warn'], completed: ['stCompleted', 'ok'], cancelled: ['stCancelled', ''] };

export default function ClientPage() {
  const { id } = useParams(); const nav = useNavigate();
  const { t, lang } = useI18n();
  const [c, setC] = useState<Client | null>(null);
  const [sheet, setSheet] = useState<null | 'link' | 'pay' | 'pkg' | 'rem' | 'renew'>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const load = () => api('/api/coach/clients/' + id).then((r) => (r.ok ? setC(r.data) : nav('/coach/clients')));
  useEffect(() => { load(); api('/api/coach/settings').then((r) => r.ok && setSettings(r.data)); }, [id]);
  const saved = () => { setSheet(null); load(); };
  if (!c) return null;
  const soon = { disabled: true, title: t('laterSlice') } as const;
  const hasPkg = !!c.package_id;
  return (
    <>
      <Header left={<Link to="/coach/clients" className="back">{t('back')}</Link>} />
      <div className="cmain">
        <div className="row" style={{ justifyContent: 'flex-start', gap: 14 }}>
          <div style={{ flex: 1 }}><h1 style={{ fontSize: 24, fontWeight: 600, letterSpacing: '-.02em' }}>{c.name}</h1><p className="mutc gymline">{c.gym_name}</p></div>
          <Link to={`/coach/clients/${c.id}/edit`} className="b2 pri" aria-label={t('edit')} title={t('edit')} style={{ flex: 'none', width: 40, height: 40, minHeight: 40, padding: 0, borderRadius: 999 }}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4L16.5 3.5z" /></svg>
          </Link>
          <button className="b2" aria-label={t('archiveBtn')} title={t('archiveBtn')} style={{ flex: 'none', width: 40, height: 40, minHeight: 40, padding: 0, borderRadius: 999, background: '#FFF1D6', color: '#B45309', border: 0 }}
            onClick={async () => { if (!confirm(t('archiveConfirm'))) return; const r = await api(`/api/coach/clients/${c.id}/archive`, {}); if (r.ok) nav('/coach/clients'); }}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 7h18v4H3z" /><path d="M5 11v8h14v-8M10 15h4" /></svg>
          </button>
        </div>
        <div className="card2 glow">
          {hasPkg ? <><p className="lbl">{t('packageOf', { n: c.classes_total })}</p><p className="big">{t('leftN', { n: c.classes_left ?? 0 })}</p>
</> : <p className="mutc">{t('noPackage')}</p>}
        </div>
        {c.membership_kind && (() => {
          const ent = c.membership_kind === 'entries'; const left = ent ? (c.entries_total ?? 0) - (c.entries_used ?? 0) : 0;
          const tag = ent ? (left <= 0 ? ['bad', t('entriesUsedUp')] : [left <= 3 ? 'warn' : 'ok', t('entriesLeftTag', { n: left })])
            : c.membership_days_left !== null ? [c.membership_days_left < 0 ? 'bad' : c.membership_days_left <= 7 ? 'warn' : 'ok', c.membership_days_left < 0 ? t('expired') : t('daysLeft', { n: lang === 'ar' ? daysText(c.membership_days_left, 'ar') : c.membership_days_left })] : null;
          return <div className="card2">
            <div className="row"><h2 className="lbl">{t('gymMembership')}</h2>{tag && <span className={'tag ' + tag[0]}>{tag[1]}</span>}</div>
            <div className="row"><div><b>{t(ent ? 'entriesMembership' : 'monthly')}</b>
              <p className="mutc">{ent ? t('entriesOf', { l: left, t: c.entries_total ?? 0 }) : <>{dmy(c.membership_starts!, false)} {lang === 'ar' ? '←' : '→'} {dmy(c.membership_ends!, false)}</>}</p></div>
              <button className="b2 pri" style={{ flex: 'none' }} onClick={() => setSheet('renew')}>{t('renew')}</button></div>
            {ent && c.entry_rule === 'coach_marks' && <div className="row"><span className="mutc">{c.last_entry_on ? t('lastEntry', { d: dmy(c.last_entry_on, false) }) : ''}</span>
              <button className="b2" style={{ flex: 'none' }} disabled={left <= 0} onClick={async () => { const r = await api(`/api/coach/clients/${c.id}/entry`, {}); if (r.ok) load(); }}>{t('markEntry')}</button></div>}
            {ent && c.entry_rule === 'class_completed' && <p className="mutc">{t('entryAuto')}</p>}
          </div>; })()}
        <div className="card2">
          <h2 className="lbl">{t('payments')}</h2>
          {hasPkg && <div className="row" style={{ background: '#F4F6FB', borderRadius: 16, padding: '12px 14px' }}>
            <div><p className="mutc">{t('priceL')}</p><b>{money(c.price_minor, c.currency)}</b></div>
            <div><p className="mutc">{t('paidL')}</p><b style={{ color: '#0E8F63' }}>{money(c.paid_minor, c.currency)}</b></div>
            <div><p className="mutc">{t('leftL')}</p><b style={{ color: c.owed_minor ? '#B45309' : undefined }}>{money(c.owed_minor, c.currency)}</b></div></div>}
          <p className="lbl" style={{ marginTop: 4 }}>{t('paymentLog')}</p>
          {c.payments?.length ? c.payments.map((p) => <div className="row" key={p.id}><span className="mutc">{dmy(p.paid_on, false)}</span><b>{money(p.amount_minor, c.currency)}</b></div>) : <p className="mutc">{t('noPayments')}</p>}
          <button className="b2 pri" style={{ flex: 'none' }} disabled={!hasPkg || c.owed_minor <= 0} onClick={() => setSheet('pay')}>{t('logPayment')}</button>
        </div>
        <div className="card2">
          <h2 className="lbl">{t('classes')}</h2>
          {c.classes?.length ? c.classes.map((k) => { const [key, cls] = ST[k.status] ?? ['stScheduled', '']; const noGym = k.status === 'scheduled' && !!c.membership_ends && dateOf(k.starts_at) > c.membership_ends; return (
            <div className="row" key={k.id}><span style={{ whiteSpace: "nowrap" }}>{classWhen(k.starts_at, lang)}</span><span style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>{noGym && <span className="tag bad">{t('classNoGym')}</span>}<span className={'tag ' + cls}>{t(key as any)}</span></span></div>); }) : <p className="mutc">{t('noClasses')}</p>}
        </div>
        <div className="row"><button className="b2" onClick={() => setSheet('rem')}>{t('copyReminder')}</button><button className="b2" onClick={() => setSheet('link')}>{c.has_login ? t('sendReset') : t('recoverSetup')}</button></div>
        <div className="row"><button className="b2" onClick={() => setSheet('pkg')}>{t('newPackage')}</button><button className="b2" {...soon}>{t('history')}</button></div>
      </div>
      {sheet === 'link' && <LinkSheet client={c} onClose={() => setSheet(null)} />}
      {sheet === 'pay' && <PaymentSheet client={c} onClose={() => setSheet(null)} onSaved={saved} />}
      {sheet === 'renew' && <RenewSheet client={c} onClose={() => setSheet(null)} onSaved={saved} />}
      {sheet === 'pkg' && settings && <PackageSheet client={c} settings={settings} onClose={() => setSheet(null)} onSaved={saved} />}
      {sheet === 'rem' && <ReminderSheet client={c} onClose={() => setSheet(null)} />}
    </>
  );
}
