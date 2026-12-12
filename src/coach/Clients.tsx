import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { daysText, money } from '../lib/format';
import { Header, type Client, Skel } from './common';
import { InviteSheet } from './Sheets';
import { useLocation, useNavigate } from 'react-router-dom';

export default function Clients() {
  const { t, lang } = useI18n();
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<Client[] | null>(null);
  const loc = useLocation(); const nav = useNavigate();
  const invite = (loc.state as any)?.invite as { name: string; phone: string; lang: 'ar' | 'en'; path: string } | undefined;

  useEffect(() => {
    const h = setTimeout(() => api('/api/coach/clients?q=' + encodeURIComponent(q)).then((r) => setRows(r.ok ? r.data : [])), q ? 200 : 0);
    return () => clearTimeout(h);
  }, [q]);

  return (
    <>
      <Header title={t('clients')} />
      <div className="cmain">
        <input className="in2" type="search" aria-label={t('searchClients')} placeholder={t('searchClients')} value={q} onChange={(e) => setQ(e.target.value)} />
        {!rows && <Skel />}
        {rows?.map((c) => (
          <Link key={c.id} to={`/coach/clients/${c.id}`} className="card2" style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <b>{c.name}</b>
              <p className="mutc gymline">{c.classes_left !== null && t('listClasses', { l: c.classes_left, t: c.classes_total })}</p>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'flex-end' }}>
              {c.owed_minor > 0 ? <span className="tag warn">{money(c.owed_minor, c.currency)} {t('owed')}</span> : <span className="tag ok">{t('paid')}</span>}
              {c.membership_kind === 'entries' && (() => { const l = (c.entries_total ?? 0) - (c.entries_used ?? 0); return l <= 0 ? <span className="tag bad">{t('gymExpired')}</span> : <span className="mutc">{t('gymEntriesLeft', { n: l })}</span>; })()}
              {c.membership_kind !== 'entries' && c.membership_days_left !== null && (c.membership_days_left < 0 ? <span className="tag bad">{t('gymExpired')}</span> : <span className="mutc">{t('gymLeft', { n: c.membership_days_left, days: c.membership_days_left === 1 ? 'day' : 'days', d: daysText(c.membership_days_left, lang) })}</span>)}
            </div>
          </Link>
        ))}
        {rows && rows.length === 0 && <p className="mutc" style={{ textAlign: 'center', padding: 24 }}>{q ? t('noMatch') : t('noClients')}</p>}
        <Link to="/coach/clients/new" className="b2 pri" style={{ marginTop: 8, flex: 'none', minHeight: 52 }}>{t('addClient')}</Link>
      </div>
      {invite && <InviteSheet {...invite} onDone={() => nav('/coach/clients', { replace: true, state: null })} />}
    </>
  );
}
