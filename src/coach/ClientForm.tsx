import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../lib/api';
import { dictFor, useI18n, type Key } from '../lib/i18n';
import { addDaysIso, addMonthIso, buildPhone, dmy, firstName, fromMinor, parseDmy, splitPhone, todayIso, toMinor } from '../lib/format';
import { Header, Sheet, type Client, type Settings } from './common';
import { ALL_COUNTRIES, DEFAULT_ISO } from '../lib/countries';

const Segs = ({ value, onChange, options, disabled }: { value: string; onChange: (v: any) => void; options: [string, string][]; disabled?: boolean }) => (
  <div className="segs" style={disabled ? { opacity: 0.55 } : undefined}>{options.map(([v, l]) => <button type="button" key={v} disabled={disabled} className={'seg' + (v === value ? ' on' : '')} onClick={() => onChange(v)}>{l}</button>)}</div>
);

function CountryPicker({ iso, setIso }: { iso: string; setIso: (v: string) => void }) {
  const { t, lang } = useI18n();
  const [open, setOpen] = useState(false); const [q, setQ] = useState('');
  const cur = ALL_COUNTRIES.find((c) => c.iso === iso)!;
  const needle = q.trim().toLowerCase().replace(/^\+/, '');
  const list = ALL_COUNTRIES.filter((c) => !needle || c.en.toLowerCase().includes(needle) || c.ar.includes(needle) || c.cc.startsWith(needle) || c.iso.toLowerCase() === needle);
  return (
    <>
      <button type="button" className="in2 ccbtn" aria-label={t('countryCode')} onClick={() => { setQ(''); setOpen(true); }}>
        <span>{cur.flag} +{cur.cc}</span><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#2F6FED" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
      </button>
      {open && (
        <Sheet onClose={() => setOpen(false)}>
          <div className="row"><h2 className="stitle">{t('countryCode')}</h2><button type="button" className="scancel" onClick={() => setOpen(false)}>{t('close')}</button></div>
          <input className="in2" type="search" autoFocus onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }} placeholder={t("searchCountry")} aria-label={t('searchCountry')} value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="cclist">
            {list.map((c) => (
              <button type="button" key={c.iso} className={'ccrow' + (c.iso === iso ? ' on' : '')} onClick={() => { setIso(c.iso); setOpen(false); }}>
                <span>{c.flag} {lang === 'ar' ? c.ar : c.en}</span><span className="mutc" dir="ltr">+{c.cc}</span>
              </button>
            ))}
            {list.length === 0 && <p className="mutc" style={{ padding: 12, textAlign: 'center' }}>{t('noCountry')}</p>}
          </div>
        </Sheet>
      )}
    </>
  );
}

function PhoneField({ iso, num, setIso, setNum, label }: { iso: string; num: string; setIso: (v: string) => void; setNum: (v: string) => void; label: string }) {
  return (
    <div className="fld2"><label htmlFor="ph">{label}</label>
      <div className="phonerow" dir="ltr">
        <CountryPicker iso={iso} setIso={setIso} />
        <input id="ph" className="in2" type="tel" inputMode="tel" placeholder={label} value={num} onChange={(e) => setNum(e.target.value)} autoComplete="off" />
      </div>
    </div>
  );
}

export default function ClientForm({ edit = false }: { edit?: boolean }) {
  const { t, lang: ui } = useI18n();
  const nav = useNavigate(); const { id } = useParams();
  const [s, setS] = useState<Settings | null>(null);
  const [name, setName] = useState(''); const [iso, setIso] = useState(DEFAULT_ISO); const [num, setNum] = useState('');
  const [lang, setLang] = useState<'en' | 'ar'>(ui);
  const [gym, setGym] = useState(''); const [type, setType] = useState('');
  const [currency, setCurrency] = useState<'ILS' | 'USD'>('ILS');
  const [price, setPrice] = useState(''); const [paid, setPaid] = useState('');
  const [start, setStart] = useState(dmy(todayIso())); const [end, setEnd] = useState(dmy(addMonthIso(todayIso())));
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const [client, setClient] = useState<Client | null>(null);

  useEffect(() => {
    (async () => {
      const st = await api('/api/coach/settings'); if (!st.ok) return;
      const set: Settings = st.data; setS(set);
      const gyms = set.gyms.filter((g) => g.active), types = set.package_types.filter((p) => p.active);
      if (edit) {
        const r = await api('/api/coach/clients/' + id); if (!r.ok) return nav('/coach/clients');
        const c: Client = r.data; setClient(c); setName(c.name); setGym(c.gym_id); setCurrency(c.currency);
        const sp = splitPhone(c.phone); setIso(sp.iso); setNum(sp.national);
      } else {
        setGym(gyms[0]?.id ?? ''); setType(types[0]?.id ?? ''); setCurrency(set.default_currency);
        if (types[0]) setPrice(fromMinor(types[0].price_minor));
      }
    })();
  }, []);

  const pickType = (v: string) => { setType(v); const p = s?.package_types.find((x) => x.id === v); if (p && currency === s?.default_currency) setPrice(fromMinor(p.price_minor)); };

  async function submit(e: FormEvent) {
    e.preventDefault(); setErr('');
    const phone = buildPhone(ALL_COUNTRIES.find((c) => c.iso === iso)!.cc, num);
    if (edit) {
      setBusy(true);
      const r = await api('/api/coach/clients/' + id, { name, phone, currency, gym_id: gym });
      setBusy(false);
      return r.ok ? nav('/coach/clients/' + id) : setErr(t(('err_' + r.data.error) as Key) ?? t('generic'));
    }
    const price_minor = toMinor(price), first_payment_minor = toMinor(paid), ms = parseDmy(start), me = parseDmy(end);
    if (price_minor === null || first_payment_minor === null) return setErr(t('err_amount_invalid'));
    if (!ms || !me || me <= ms) return setErr(t('err_dates_invalid'));
    setBusy(true);
    const r = await api('/api/coach/clients', { name, phone, lang, currency, gym_id: gym, package_type_id: type, price_minor, first_payment_minor, membership_starts: ms, membership_ends: me });
    setBusy(false);
    if (!r.ok) { const k = ('err_' + r.data.error) as Key; return setErr(dictFor(ui, k) || t('generic')); }
    nav('/coach/clients', { state: { invite: { name: name.trim(), phone, lang, path: r.data.invite_path } } });
  }

  if (!s) return null;
  const gyms = s.gyms.filter((g) => g.active), types = s.package_types.filter((p) => p.active);
  const preview = dictFor(lang, 'inviteTextPreview', { name: firstName(name) || '…' });
  return (
    <form onSubmit={submit} style={{ display: 'contents' }}>
      <Header left={<button type="button" className="back" onClick={() => nav(edit ? '/coach/clients/' + id : '/coach/clients')}>{t('cancel')}</button>} />
      <div className="cmain">
        <h1 style={{ fontSize: 26, fontWeight: 600, letterSpacing: '-.02em' }}>{t(edit ? 'editClientTitle' : 'addClientTitle')}</h1>
        <div className="fld2"><label htmlFor="n">{t('name')}</label><input id="n" className="in2" placeholder={t('name')} value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" required /></div>
        <PhoneField iso={iso} num={num} setIso={setIso} setNum={setNum} label={t('phone')} />
        {!edit && <div className="fld2"><label>{t('clientLang')}</label><Segs value={lang} onChange={setLang} options={[['en', 'English'], ['ar', 'عربي']]} /></div>}
        <div className="row" style={{ alignItems: 'flex-start' }}>
          <div className="fld2"><label htmlFor="g">{t('gym')}</label><select id="g" className="in2" value={gym} onChange={(e) => setGym(e.target.value)}>{gyms.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select></div>
          {!edit && <div className="fld2"><label htmlFor="pk">{t('packageType')}</label><select id="pk" className="in2" value={type} onChange={(e) => pickType(e.target.value)}>{types.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>}
        </div>
        <div className="fld2"><label>{t('currency')}</label><Segs value={currency} onChange={setCurrency} disabled={edit && !!client?.has_payments} options={[['ILS', t('ils')], ['USD', t('usd')]]} />{edit && client?.has_payments && <p className="mutc">{t('currencyLocked')}</p>}</div>
        {!edit && <>
          <div className="row" style={{ alignItems: 'flex-start' }}>
            <div className="fld2"><label htmlFor="pr">{t('price')}</label><input id="pr" className="in2" placeholder={t('price')} inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} dir="ltr" /></div>
            <div className="fld2"><label htmlFor="paid">{t('firstPayment')}</label><input id="paid" className="in2" placeholder={t('firstPayment')} inputMode="decimal" value={paid} onChange={(e) => setPaid(e.target.value)} dir="ltr" required /></div>
          </div>
          <h2 className="lbl" style={{ marginTop: 2 }}>{t('membershipMonthly')}</h2>
          <div className="row" style={{ alignItems: 'flex-start' }}>
            <div className="fld2"><label htmlFor="s">{t('starts')}</label><input id="s" className="in2" placeholder={t('starts')} value={start} onChange={(e) => setStart(e.target.value)} dir="ltr" required /></div>
            <div className="fld2"><label htmlFor="e">{t('ends')}</label><input id="e" className="in2" placeholder={t('ends')} value={end} onChange={(e) => setEnd(e.target.value)} dir="ltr" required /></div>
          </div>
          <div className="card2 dash"><h2 className="lbl">{t('inviteMessage')}</h2><p className="mutc" dir={lang === 'ar' ? 'rtl' : 'ltr'}>{preview}</p></div>
        </>}
        {edit && <>
          <div className="card2 dash"><p className="mutc">{t('editNote')}</p></div>
        </>}
        {err && <div className="err" role="alert">{err}</div>}
        <button className="b2 pri" style={{ flex: 'none', minHeight: 52, marginTop: 'auto' }} disabled={busy}>{busy ? t('saving') : t(edit ? 'saveChanges' : 'saveSend')}</button>
      </div>
    </form>
  );
}
