import { useState, type FormEvent } from 'react';
import { api } from '../lib/api';
import { dictFor, useI18n, type Key } from '../lib/i18n';
import { addDaysIso, classWhen, dmy, firstName, fromMinor, money, parseDmy, SYMBOL, toMinor, todayIso, whatsapp } from '../lib/format';
import { copyText, Sheet, useToast, type Client, type Settings } from './common';

const errText = (t: (k: Key) => string, code: string) => t(('err_' + code) as Key) || t('generic');

export function PaymentSheet({ client, onClose, onSaved }: { client: Client; onClose: () => void; onSaved: () => void }) {
  const { t } = useI18n(); const toast = useToast();
  const [amount, setAmount] = useState(fromMinor(client.owed_minor));
  const [date, setDate] = useState(dmy(todayIso())); const [note, setNote] = useState('');
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  async function save(e: FormEvent) {
    e.preventDefault(); setErr('');
    const a = toMinor(amount), d = parseDmy(date);
    if (a === null || a <= 0) return setErr(t('err_amount_invalid'));
    if (!d) return setErr(t('err_dates_invalid'));
    setBusy(true); const r = await api(`/api/coach/clients/${client.id}/payments`, { amount_minor: a, paid_on: d, note: note.trim() || undefined }); setBusy(false);
    if (r.ok) { toast(t('paymentSaved')); onSaved(); } else setErr(errText(t, r.data.error));
  }
  return (
    <Sheet onClose={onClose}><form onSubmit={save} style={{ display: 'contents' }}>
      <div className="row"><h2 className="stitle">{t('lpTitle')}</h2><button type="button" className="scancel" onClick={onClose}>{t('cancel')}</button></div>
      <p className="mutc">{t('lpFor', { name: client.name, pkg: client.package_name ?? '' })}</p>
      <div className="row" style={{ alignItems: 'flex-start' }}>
        <div className="fld2"><label htmlFor="am">{t('amountL', { sym: SYMBOL[client.currency] })}</label><input id="am" className="in2" placeholder={t('amountL', { sym: SYMBOL[client.currency] })} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} dir="ltr" autoFocus required /></div>
        <div className="fld2"><label htmlFor="dt">{t('dateL')}</label><input id="dt" className="in2" placeholder={t('dateL')} value={date} onChange={(e) => setDate(e.target.value)} dir="ltr" required /></div>
      </div>
      <div className="fld2"><label htmlFor="nt">{t('noteL')}</label><input id="nt" className="in2" placeholder={t('notePh')} value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} /></div>
      {err && <div className="err" role="alert">{err}</div>}
      <button className="b2 pri" style={{ flex: 'none', minHeight: 52 }} disabled={busy}>{t('savePayment')}</button>
    </form></Sheet>
  );
}

export function PackageSheet({ client, settings, onClose, onSaved }: { client: Client; settings: Settings; onClose: () => void; onSaved: () => void }) {
  const { t } = useI18n(); const toast = useToast();
  const types = settings.package_types.filter((p) => p.active);
  const [type, setType] = useState(types[0]?.id ?? ''); const [price, setPrice] = useState(types[0] ? fromMinor(types[0].price_minor) : '');
  const [paid, setPaid] = useState('0');
  const [starts, setStarts] = useState(dmy(client.package_id && client.valid_until >= todayIso() ? client.valid_until : todayIso()));
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const running = !!client.package_id && (client.classes_left ?? 0) > 0 && client.valid_until >= todayIso();
  const chosen = types.find((x) => x.id === type);
  const pick = (v: string) => { setType(v); const p = types.find((x) => x.id === v); if (p) setPrice(fromMinor(p.price_minor)); };
  async function save(e: FormEvent) {
    e.preventDefault(); setErr('');
    const pm = toMinor(price), fp = toMinor(paid), sd = parseDmy(starts);
    if (pm === null || fp === null) return setErr(t('err_amount_invalid'));
    if (!sd) return setErr(t('err_dates_invalid'));
    setBusy(true); const r = await api(`/api/coach/clients/${client.id}/packages`, { package_type_id: type, price_minor: pm, first_payment_minor: fp, starts_on: sd }); setBusy(false);
    if (r.ok) { toast(r.data.extended ? t('pkgExtended', { n: (client.classes_left ?? 0) + (chosen?.classes ?? 0) }) : t('pkgAdded', { d: starts })); onSaved(); } else setErr(errText(t, r.data.error));
  }
  return (
    <Sheet onClose={onClose}><form onSubmit={save} style={{ display: 'contents' }}>
      <div className="row"><h2 className="stitle">{t('npTitle')}</h2><button type="button" className="scancel" onClick={onClose}>{t('cancel')}</button></div>
      <p className="mutc">{t(running ? 'npForAdd' : 'npFor', { name: client.name })}</p>
      <div className="row" style={{ alignItems: 'flex-start' }}>
        <div className="fld2"><label htmlFor="npt">{t('packageType')}</label><select id="npt" className="in2" value={type} onChange={(e) => pick(e.target.value)}>{types.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
        <div className="fld2"><label htmlFor="npp">{t('price')}</label><input id="npp" className="in2" placeholder={t('price')} inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} dir="ltr" required /></div>
      </div>
      <div className="row" style={{ alignItems: 'flex-start' }}>
        <div className="fld2"><label htmlFor="npf">{t('firstPayment')}</label><input id="npf" className="in2" placeholder={t('firstPayment')} inputMode="decimal" value={paid} onChange={(e) => setPaid(e.target.value)} dir="ltr" required /></div>
        {!running && <div className="fld2"><label htmlFor="nps">{t('starts')}</label><input id="nps" className="in2" placeholder={t('starts')} value={starts} onChange={(e) => setStarts(e.target.value)} dir="ltr" required /></div>}
      </div>
      {running && chosen && <div className="card2 dash"><p className="mutc">{t('npAdds', { n: chosen.classes, a: client.classes_left ?? 0, b: (client.classes_left ?? 0) + chosen.classes, d: dmy(addDaysIso(client.valid_until, chosen.valid_days), false) })}</p></div>}
      {err && <div className="err" role="alert">{err}</div>}
      <button className="b2 pri" style={{ flex: 'none', minHeight: 52 }} disabled={busy}>{t('startPackage')}</button>
    </form></Sheet>
  );
}

type Slot = 'pay' | 'gym' | 'class';
export function ReminderSheet({ client, onClose }: { client: Client; onClose: () => void }) {
  const { t, lang: ui } = useI18n(); const toast = useToast();
  const [slot, setSlot] = useState<Slot>('pay');
  const [lang, setLang] = useState<'en' | 'ar'>(client.lang);
  const next = client.classes?.filter((c) => c.status === 'scheduled' && new Date(c.starts_at) > new Date()).sort((a, b) => a.starts_at.localeCompare(b.starts_at))[0];
  const name = firstName(client.name);
  const msg: Record<Slot, string | null> = {
    pay: client.owed_minor > 0 ? dictFor(lang, 'msgPayment', { name, amount: money(client.owed_minor, client.currency), n: client.classes_total }) : null,
    gym: client.membership_ends ? dictFor(lang, 'msgGym', { name, date: dmy(client.membership_ends, false) }) : null,
    class: next ? dictFor(lang, 'msgClass', { name, when: classWhen(next.starts_at, lang) }) : null,
  };
  const empty: Record<Slot, Key> = { pay: 'remPaid', gym: 'remGym', class: 'remNoClass' };
  const text = msg[slot];
  return (
    <Sheet onClose={onClose}>
      <div className="row"><h2 className="stitle">{t('remTitle')}</h2><button className="scancel" onClick={onClose}>{t('close')}</button></div>
      <div className="segs">{([['pay', 'remPayment'], ['gym', 'remGym'], ['class', 'remClass']] as [Slot, Key][]).map(([k, l]) => <button key={k} className={'seg' + (slot === k ? ' on' : '')} onClick={() => setSlot(k)}>{t(l)}</button>)}</div>
      <div className="row"><span className="mutc">{t('msgLang')}</span>
        <div className="segs" style={{ width: 150 }}>{([['ar', 'عربي'], ['en', 'English']] as const).map(([k, l]) => <button key={k} className={'seg' + (lang === k ? ' on' : '')} style={{ minHeight: 34, fontSize: 13 }} onClick={() => setLang(k)}>{l}</button>)}</div></div>
      <div className="msg" dir={lang === 'ar' ? 'rtl' : 'ltr'}>{text ?? t(empty[slot])}</div>
      <div className="row">
        <button className="b2" disabled={!text} onClick={async () => { if (text && (await copyText(text))) toast(t('copied')); }}>{t('copyMsg')}</button>
        {text ? <a className="b2 pri" href={whatsapp(client.phone, text)} target="_blank" rel="noreferrer">{t('openWa')}</a> : <button className="b2 pri" disabled>{t('openWa')}</button>}
      </div>
    </Sheet>
  );
}
