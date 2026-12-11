import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { Shell } from './Shell';

export const COACH_WHATSAPP = import.meta.env.VITE_COACH_WHATSAPP as string | undefined; // digits only, e.g. 9725XXXXXXXX

export function LinkExpired() {
  const { t } = useI18n();
  return (
    <Shell>
      <div className="badge" aria-hidden="true">!</div>
      <div><h1 className="h1" style={{ fontSize: 30 }}>{t('expiredTitle')}</h1><p className="mut" style={{ marginTop: 10 }}>{t('expiredSub')}</p></div>
      {COACH_WHATSAPP && <a className="btn" href={`https://wa.me/${COACH_WHATSAPP}`} target="_blank" rel="noreferrer">{t('whatsapp')}</a>}
      <Link className="lnk" style={{ textAlign: 'center' }} to="/login">{t('haveAccount')}</Link>
    </Shell>
  );
}

export default function Setup() {
  const { token = '' } = useParams();
  const { t, setLang } = useI18n();
  const nav = useNavigate();
  const [info, setInfo] = useState<any>(null);
  const [username, setU] = useState(''); const [password, setP] = useState('');
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);

  useEffect(() => { api(`/api/invite/${token}`).then((r) => {
    if (r.data.state !== 'valid') return nav('/link-expired', { replace: true });
    setInfo(r.data); setLang(r.data.lang);   // the language the coach chose for this trainee
  }); }, [token]);

  async function submit(e: FormEvent) {
    e.preventDefault(); setErr(''); setBusy(true);
    const r = await api(`/api/invite/${token}/accept`, { username, password });
    setBusy(false);
    if (r.ok) return nav('/home', { replace: true });
    if (r.status === 410) return nav('/link-expired', { replace: true });
    const map: Record<string, any> = { username_taken: 'usernameTaken', username_invalid: 'usernameInvalid', password_short: 'passwordShort' };
    setErr(t(map[r.data.error] ?? 'generic'));
  }
  if (!info) return <Shell><p className="mut">{t('loading')}</p></Shell>;
  const isReset = info.kind === 'reset';
  return (
    <Shell>
      <div>
        {isReset ? <h1 className="h1">{t('resetTitle')}</h1>
          : <><p className="mut" style={{ fontSize: 18 }}>{t('welcome')}</p><h1 className="h1">{info.name}</h1></>}
        <p className="mut" style={{ marginTop: 10 }}>{isReset ? t('resetSub') : t('setupSub')}</p>
      </div>
      <form onSubmit={submit} style={{ display: 'contents' }}>
        {!isReset && <div className="fld"><label htmlFor="u">{t('username')}</label>
          <input id="u" className="in" placeholder={t('usernamePh')} value={username} onChange={(e) => setU(e.target.value)} autoCapitalize="none" autoCorrect="off" autoComplete="username" dir="ltr" /></div>}
        <div className="fld"><label htmlFor="pw">{isReset ? t('newPassword') : t('password')}</label>
          <input id="pw" className="in" type="password" placeholder={isReset ? t('newPassword') : t('password')} value={password} onChange={(e) => setP(e.target.value)} autoComplete="new-password" dir="ltr" /></div>
        {err && <div className="err" role="alert">{err}</div>}
        <button className="btn" disabled={busy || !password || (!isReset && !username)}>{isReset ? t('savePassword') : busy ? t('creating') : t('createAccount')}</button>
      </form>
      {!isReset && <p className="mut">{t('setupNote')}</p>}
      <p className="mut">{t('forgotLater')}</p>
    </Shell>
  );
}
