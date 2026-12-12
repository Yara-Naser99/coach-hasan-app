import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { dmy } from '../lib/format';
import { Header, type Client, Skel } from './common';

export default function Archived() {
  const { t } = useI18n();
  const [rows, setRows] = useState<(Client & { archived_on?: string })[] | null>(null);
  const load = () => api('/api/coach/clients?archived=1').then((r) => setRows(r.ok ? r.data : []));
  useEffect(() => { load(); }, []);
  const restore = async (id: string) => { const r = await api(`/api/coach/clients/${id}/restore`, {}); if (r.ok) load(); };
  return (
    <>
      <Header left={<div><Link to="/coach/settings" className="back">‹ {t('settingsBack')}</Link><h1>{t('archivedClients')}</h1></div>} />
      <div className="cmain">
        {!rows && <Skel />}
        {rows?.map((c) => (
          <div key={c.id} className="card2" style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <div style={{ flex: 1, minWidth: 0 }}><b>{c.name}</b><p className="mutc">{[c.gym_name, c.archived_on && t('archivedOn', { d: dmy(c.archived_on, false) })].filter(Boolean).join(' · ')}</p></div>
            <button className="b2" style={{ flex: 'none', minHeight: 40, background: '#E3EDFF', color: '#2F6FED' }} onClick={() => restore(c.id)}>{t('restore')}</button>
          </div>
        ))}
        {rows && rows.length === 0 && <p className="mutc" style={{ textAlign: 'center', padding: 24 }}>{t('noArchived')}</p>}
        <p className="mutc" style={{ padding: '0 4px' }}>{t('archivedNote')}</p>
      </div>
    </>
  );
}
