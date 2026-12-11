import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api';
import { useI18n, type Key } from '../lib/i18n';
import { addDaysIso, dmy, todayIso } from '../lib/format';
import { Header, Sheet, useToast, type Client, type Settings } from './common';

type Cls = { id: string; client_id: string; client_name: string; gym_id: string | null; gym_name: string | null; day: string; time: string; status: string; session: number; classes_total: number };
const ST: Record<string, [Key, string]> = { scheduled: ['stScheduled', ''], pending: ['stPending', 'warn'], completed: ['stCompleted', 'ok'], cancelled: ['stCancelled', ''], no_show: ['stNoShow', 'bad'] };
const errText = (t: (k: Key) => string, code: string) => t(('err_' + code) as Key) || t('generic');

function clock(hhmm: string, lang: string) {
  const [h, m] = hhmm.split(':').map(Number);
  const ap = h >= 12 ? (lang === 'ar' ? 'م' : 'pm') : (lang === 'ar' ? 'ص' : 'am');
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${ap}`;
}
const weekStart = (iso: string) => addDaysIso(iso, -new Date(iso + 'T00:00:00Z').getUTCDay()); // weeks start on Sunday
const dayName = (iso: string, lang: string) => new Intl.DateTimeFormat(lang === 'ar' ? 'ar' : 'en-GB', { weekday: 'short', timeZone: 'UTC', numberingSystem: 'latn' } as any).format(new Date(iso + 'T00:00:00Z'));

export default function Schedule() {
  const { t, lang } = useI18n(); const toast = useToast();
  const [day, setDay] = useState(todayIso());
  const [gym, setGym] = useState('');
  const [rows, setRows] = useState<Cls[] | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [sheet, setSheet] = useState<null | 'book' | Cls>(null);
  const [move, setMove] = useState<Cls | null>(null);
  const start = weekStart(day);
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDaysIso(start, i)), [start]);
  const load = () => api(`/api/coach/schedule?from=${day}&to=${day}`).then((r) => r.ok && setRows(r.data));
  useEffect(() => { load(); }, [day]);
  useEffect(() => { api('/api/coach/settings').then((r) => r.ok && setSettings(r.data)); }, []);
  const shown = (rows ?? []).filter((r) => !gym || r.gym_id === gym);
  const saved = (msg: Key) => { setSheet(null); setMove(null); toast(t(msg)); load(); };
  const month = new Intl.DateTimeFormat(lang === 'ar' ? 'ar' : 'en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC', numberingSystem: 'latn' } as any).format(new Date(day + 'T00:00:00Z'));
  return (
    <>
      <Header title={t('schedule')} />
      <div className="cmain">
        <div className="row"><button className="rbtn" aria-label={t('prevWeek')} onClick={() => setDay(addDaysIso(day, -7))}>‹</button>
          <b style={{ fontSize: 15 }}>{month}</b>
          <button className="rbtn" aria-label={t('nextWeek')} onClick={() => setDay(addDaysIso(day, 7))}>›</button></div>
        <div className="row" style={{ gap: 6 }}>{days.map((d) => (
          <button key={d} className={'day' + (d === day ? ' on' : '')} onClick={() => setDay(d)} aria-pressed={d === day}>
            <span>{dayName(d, lang)}</span><b>{Number(d.slice(8))}</b>{d === todayIso() && <i className="dot" />}</button>))}</div>
        <div className="chips">
          <button className={'chip' + (!gym ? ' on' : '')} onClick={() => setGym('')}>{t('allGyms')}</button>
          {settings?.gyms.filter((g) => g.active).map((g) => <button key={g.id} className={'chip' + (gym === g.id ? ' on' : '')} onClick={() => setGym(g.id)}>{g.name}</button>)}
        </div>
        {rows && !shown.length && <p className="mutc" style={{ padding: '14px 4px' }}>{t('noClassesDay')}</p>}
        {shown.map((k) => { const [key, cls] = ST[k.status] ?? ST.scheduled; return (
          <div className="slot" key={k.id}><div className="time">{clock(k.time, lang)}</div>
            <button className="card2 clsbtn" onClick={() => setSheet(k)}>
              <div className="row"><b>{k.client_name}</b>{k.gym_name && <span className="tag">{k.gym_name}</span>}</div>
              <div className="row"><span className="mutc">{t('sessionOf', { n: k.session, t: k.classes_total })}</span><span className={'tag ' + cls}>{t(key)}</span></div>
            </button></div>); })}
        <button className="b2 pri" style={{ flex: 'none', marginTop: 4 }} onClick={() => setSheet('book')}>{t('bookClassBtn')}</button>
      </div>
      {sheet === 'book' && <BookSheet day={day} onClose={() => setSheet(null)} onSaved={() => saved('classBooked')} />}
      {sheet && sheet !== 'book' && !move && <ClassSheet k={sheet} onClose={() => setSheet(null)} onMove={() => setMove(sheet)} onSaved={() => saved('classUpdated')} />}
      {move && <MoveSheet k={move} onClose={() => { setMove(null); setSheet(null); }} onSaved={() => saved('classMoved')} />}
    </>
  );
}

function BookSheet({ day, onClose, onSaved }: { day: string; onClose: () => void; onSaved: () => void }) {
  const { t } = useI18n();
  const [clients, setClients] = useState<Client[]>([]);
  const [cid, setCid] = useState(''); const [date, setDate] = useState(day); const [time, setTime] = useState('16:00');
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  useEffect(() => { api('/api/coach/clients').then((r) => { if (r.ok) { const l = (r.data as Client[]).filter((c) => c.package_id); setClients(l); setCid((x) => x || l.find((c) => c.bookable > 0)?.id || l[0]?.id || ''); } }); }, []);
  const c = clients.find((x) => x.id === cid);
  const full = !!c && c.bookable <= 0;
  const afterGym = !!c?.membership_ends && date > c.membership_ends;
  async function save(e: FormEvent) {
    e.preventDefault(); setErr(''); setBusy(true);
    const r = await api('/api/coach/classes', { client_id: cid, date, time }); setBusy(false);
    if (r.ok) onSaved(); else setErr(errText(t, r.data.error));
  }
  return (
    <Sheet onClose={onClose}><form onSubmit={save} style={{ display: 'contents' }}>
      <div className="row"><h2 className="stitle">{t('bookClass')}</h2><button type="button" className="scancel" onClick={onClose}>{t('cancel')}</button></div>
      <div className="fld2"><label htmlFor="bc">{t('clientL')}</label>
        <select id="bc" className="in2" value={cid} onChange={(e) => setCid(e.target.value)}>{clients.map((x) => <option key={x.id} value={x.id}>{x.name} · {t('nLeft', { n: x.bookable })}</option>)}</select></div>
      <div className="row" style={{ alignItems: 'flex-start' }}>
        <div className="fld2"><label htmlFor="bd">{t('dateL')}</label><input id="bd" type="date" className="in2" value={date} onChange={(e) => setDate(e.target.value)} dir="ltr" required disabled={full} style={full ? { opacity: .45 } : undefined} /></div>
        <div className="fld2"><label htmlFor="bt">{t('timeL')}</label><input id="bt" type="time" className="in2" value={time} onChange={(e) => setTime(e.target.value)} dir="ltr" required disabled={full} style={full ? { opacity: .45 } : undefined} /></div>
      </div>
      {full && <div className="err" role="alert">{t('noClassesNote', { n: c!.classes_total })}</div>}
      {!full && afterGym && <div className="err" role="alert">{t('gymBeforeClass', { m: dmy(c!.membership_ends!, false) })}</div>}
      {err && <div className="err" role="alert">{err}</div>}
      <div className="row">
        <button className="b2 pri" disabled={busy || full || !cid}>{t('bookClass')}</button>
        {full && <Link className="b2" to={`/coach/clients/${cid}`}>{t('newPackage')}</Link>}
      </div>
    </form></Sheet>
  );
}

function ClassSheet({ k, onClose, onMove, onSaved }: { k: Cls; onClose: () => void; onMove: () => void; onSaved: () => void }) {
  const { t, lang } = useI18n();
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const open = k.status === 'scheduled' || k.status === 'pending';
  const set = async (status: string) => {
    if (status === 'cancelled' && !confirm(t('cancelClassConfirm'))) return;
    setBusy(true); const r = await api(`/api/coach/classes/${k.id}/status`, { status }); setBusy(false);
    if (r.ok) onSaved(); else setErr(errText(t, r.data.error));
  };
  const [key, cls] = ST[k.status] ?? ST.scheduled;
  return (
    <Sheet onClose={onClose}>
      <div className="row"><h2 className="stitle">{k.client_name}</h2><button type="button" className="scancel" onClick={onClose}>{t('done')}</button></div>
      <p className="mutc">{dmy(k.day, false)} · {clock(k.time, lang)}{k.gym_name ? ` · ${k.gym_name}` : ''} · {t('sessionOf', { n: k.session, t: k.classes_total })}</p>
      <div><span className={'tag ' + cls}>{t(key)}</span></div>
      {err && <div className="err" role="alert">{err}</div>}
      {open ? <>
        <div className="row"><button className="b2 pri" disabled={busy} onClick={() => set('completed')}>{t('markCompleted')}</button><button className="b2" disabled={busy} onClick={() => set('no_show')}>{t('markNoShow')}</button></div>
        <div className="row"><button className="b2" disabled={busy} onClick={onMove}>{t('moveClass')}</button><button className="b2 danger" disabled={busy} onClick={() => set('cancelled')}>{t('cancelClass')}</button></div>
      </> : <Link className="b2" to={`/coach/clients/${k.client_id}`}>{t('openClient')}</Link>}
    </Sheet>
  );
}

function MoveSheet({ k, onClose, onSaved }: { k: Cls; onClose: () => void; onSaved: () => void }) {
  const { t, lang } = useI18n();
  const [date, setDate] = useState(k.day); const [time, setTime] = useState(k.time);
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const [ends, setEnds] = useState<string | null>(null);
  useEffect(() => { api('/api/coach/clients/' + k.client_id).then((r) => r.ok && setEnds(r.data.membership_ends)); }, []);
  async function save(e: FormEvent) {
    e.preventDefault(); setErr(''); setBusy(true);
    const r = await api(`/api/coach/classes/${k.id}/move`, { date, time }); setBusy(false);
    if (r.ok) onSaved(); else setErr(errText(t, r.data.error));
  }
  return (
    <Sheet onClose={onClose}><form onSubmit={save} style={{ display: 'contents' }}>
      <div className="row"><h2 className="stitle">{t('moveClass')}</h2><button type="button" className="scancel" onClick={onClose}>{t('cancel')}</button></div>
      <p className="mutc">{k.client_name} · {dmy(k.day, false)} · {clock(k.time, lang)}{k.gym_name ? ` · ${k.gym_name}` : ''}</p>
      <div className="row" style={{ alignItems: 'flex-start' }}>
        <div className="fld2"><label htmlFor="md">{t('dateL')}</label><input id="md" type="date" className="in2" value={date} onChange={(e) => setDate(e.target.value)} dir="ltr" required /></div>
        <div className="fld2"><label htmlFor="mt">{t('timeL')}</label><input id="mt" type="time" className="in2" value={time} onChange={(e) => setTime(e.target.value)} dir="ltr" required /></div>
      </div>
      {!!ends && date > ends && <div className="err" role="alert">{t('gymBeforeClass', { m: dmy(ends, false) })}</div>}
      {err && <div className="err" role="alert">{err}</div>}
      <button className="b2 pri" disabled={busy}>{t('moveClass')}</button>
    </form></Sheet>
  );
}
