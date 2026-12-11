import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../lib/api';
import { useI18n, type Key } from '../lib/i18n';
import { fromMinor, money, toMinor } from '../lib/format';
import { GymDot, Header, Sheet, type Settings } from './common';

type GymRow = Settings['gyms'][number]; type Pkg = Settings['package_types'][number];

function GymSheet({ gym, onClose, onSaved }: { gym: GymRow | null; onClose: () => void; onSaved: () => void }) {
  const { t } = useI18n(); const [name, setName] = useState(gym?.name ?? ''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  async function save(e: FormEvent) {
    e.preventDefault(); setErr(''); setBusy(true);
    const r = await api(gym ? `/api/coach/gyms/${gym.id}` : '/api/coach/gyms', { name }); setBusy(false);
    if (r.ok) onSaved(); else setErr(t(('err_' + r.data.error) as Key));
  }
  return (
    <Sheet onClose={onClose}><form onSubmit={save} style={{ display: 'contents' }}>
      <div className="row"><h2 className="stitle">{t(gym ? 'editGym' : 'addGym')}</h2><button type="button" className="scancel" onClick={onClose}>{t('close')}</button></div>
      <div className="fld2"><label htmlFor="gn">{t('gymName')}</label><input id="gn" className="in2" value={name} onChange={(e) => setName(e.target.value)} autoFocus required /></div>
      <div className="fld2"><label>{t('logo')}</label><button type="button" className="b2" disabled title={t('laterSlice')}>{t('uploadImage')}</button></div>
      {err && <div className="err" role="alert">{err}</div>}
      <button className="b2 pri" style={{ flex: 'none', minHeight: 52 }} disabled={busy}>{t('saveGym')}</button>
    </form></Sheet>
  );
}

function PkgSheet({ pkg, currency, onClose, onSaved }: { pkg: Pkg | null; currency: string; onClose: () => void; onSaved: () => void }) {
  const { t } = useI18n(); const [name, setName] = useState(pkg?.name ?? ''); const [classes, setClasses] = useState(String(pkg?.classes ?? 12));
  const [price, setPrice] = useState(pkg ? fromMinor(pkg.price_minor) : ''); const [days, setDays] = useState(String(pkg?.valid_days ?? 30));
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  async function save(e: FormEvent) {
    e.preventDefault(); setErr('');
    const pm = toMinor(price); if (pm === null) return setErr(t('err_values_invalid'));
    setBusy(true);
    const r = await api(pkg ? `/api/coach/package-types/${pkg.id}` : '/api/coach/package-types', { name, classes: Number(classes), price_minor: pm, valid_days: Number(days) }); setBusy(false);
    if (r.ok) onSaved(); else setErr(t(('err_' + r.data.error) as Key));
  }
  return (
    <Sheet onClose={onClose}><form onSubmit={save} style={{ display: 'contents' }}>
      <div className="row"><h2 className="stitle">{t(pkg ? 'editPackage' : 'addPackage')}</h2><button type="button" className="scancel" onClick={onClose}>{t('close')}</button></div>
      <div className="fld2"><label htmlFor="pn">{t('name')}</label><input id="pn" className="in2" value={name} onChange={(e) => setName(e.target.value)} required autoFocus /></div>
      <div className="row" style={{ alignItems: 'flex-start' }}>
        <div className="fld2"><label htmlFor="pc">{t('classesL')}</label><input id="pc" className="in2" inputMode="numeric" value={classes} onChange={(e) => setClasses(e.target.value)} dir="ltr" required /></div>
        <div className="fld2"><label htmlFor="pp">{t('price')} ({currency === 'USD' ? '$' : '₪'})</label><input id="pp" className="in2" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} dir="ltr" required /></div>
      </div>
      <div className="fld2"><label htmlFor="pd">{t('validDays')}</label><input id="pd" className="in2" inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value)} dir="ltr" required /></div>
      {err && <div className="err" role="alert">{err}</div>}
      <button className="b2 pri" style={{ flex: 'none', minHeight: 52 }} disabled={busy}>{t('savePackage')}</button>
    </form></Sheet>
  );
}

const Pencil = () => <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4" /></svg>;

export default function SettingsPage() {
  const { t } = useI18n(); const nav = useNavigate();
  const [s, setS] = useState<Settings | null>(null);
  const [gymSheet, setGymSheet] = useState<GymRow | null | 'new'>(null);
  const [pkgSheet, setPkgSheet] = useState<Pkg | null | 'new'>(null);
  const [nArch, setNArch] = useState(0);
  const load = () => { api('/api/coach/settings').then((r) => r.ok && setS(r.data)); api('/api/coach/clients?archived=1').then((r) => r.ok && setNArch(r.data.length)); };
  useEffect(() => { load(); }, []);
  if (!s) return null;
  const save = async (patch: object) => { await api('/api/coach/settings', patch); load(); };
  const closeAnd = () => { setGymSheet(null); setPkgSheet(null); load(); };
  return (
    <>
      <Header title={t('settings')} />
      <div className="cmain">
        <div className="card2">
          <div className="row"><h2 className="lbl">{t('gyms')}</h2><button className="scancel" style={{ color: '#2F6FED', fontWeight: 600 }} onClick={() => setGymSheet('new')}>{t('add')}</button></div>
          {s.gyms.filter((g) => g.active).map((g) => <div className="row" key={g.id}><span className="rowl"><GymDot name={g.name} /><b>{g.name}</b></span>
            <button className="tag" style={{ border: 0, cursor: 'pointer' }} onClick={() => setGymSheet(g)}><Pencil />{t('edit')}</button></div>)}
        </div>
        <div className="card2">
          <div className="row"><h2 className="lbl">{t('packageTypes')}</h2><button className="scancel" style={{ color: '#2F6FED', fontWeight: 600 }} onClick={() => setPkgSheet('new')}>{t('add')}</button></div>
          {s.package_types.filter((p) => p.active).map((p) => <div className="row" key={p.id}><div><b>{p.name}</b><p className="mutc">{t('classesPrice', { c: p.classes, p: money(p.price_minor, s.default_currency) })}</p></div>
            <button className="tag" style={{ border: 0, cursor: 'pointer' }} onClick={() => setPkgSheet(p)}><Pencil />{t('edit')}</button></div>)}
        </div>
        <div className="card2">
          <h2 className="lbl">{t('rules')}</h2>
          <div className="row"><span>{t('autoConfirm')}</span>
            <select className="in2" style={{ width: 'auto', minHeight: 40 }} value={s.auto_confirm_hours} onChange={(e) => save({ auto_confirm_hours: Number(e.target.value) })} aria-label={t('autoConfirm')}>
              {[24, 48, 72].map((h) => <option key={h} value={h}>{t('hoursN', { n: h })}</option>)}</select></div>
          <div className="fld2" style={{ marginTop: 6 }}><label>{t('currency')}</label>
            <div className="segs">{(['ILS', 'USD'] as const).map((c) => <button key={c} className={'seg' + (s.default_currency === c ? ' on' : '')} onClick={() => save({ default_currency: c })}>{t(c === 'ILS' ? 'ils' : 'usd')}</button>)}</div></div>
        </div>
        <div className="card2"><h2 className="lbl">{t('reminders')}</h2><div className="row"><span className="mutc">{t('remindersNote')}</span><button className="b2 pri" style={{ flex: 'none', minHeight: 40 }} disabled title={t('laterSlice')}>{t('turnOn')}</button></div></div>
        <Link to="/coach/archived" className="card2" style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}><span>{t('archivedClients')}</span><span className="mutc">{nArch} ›</span></Link>
        <button className="b2" style={{ flex: 'none' }} onClick={async () => { await api('/api/auth/logout', {}); nav('/coach/login', { replace: true }); }}>{t('logOut')}</button>
      </div>
      {gymSheet && <GymSheet gym={gymSheet === 'new' ? null : gymSheet} onClose={() => setGymSheet(null)} onSaved={closeAnd} />}
      {pkgSheet && <PkgSheet pkg={pkgSheet === 'new' ? null : pkgSheet} currency={s.default_currency} onClose={() => setPkgSheet(null)} onSaved={closeAnd} />}
    </>
  );
}
