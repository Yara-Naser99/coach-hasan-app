import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { Shell } from './Shell';

export default function Login({ coach = false }: { coach?: boolean }) {
  const { t, setLang } = useI18n();
  const nav = useNavigate();
  const [username, setU] = useState(''); const [password, setP] = useState('');
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault(); setErr(''); setBusy(true);
    const r = await api('/api/auth/login', { username, password, as: coach ? 'coach' : 'client' });
    setBusy(false);
    if (!r.ok) return setErr(r.status === 401 ? t('badCreds') : t('generic'));
    setLang(r.data.lang);
    nav(coach ? '/coach' : '/home', { replace: true });
  }
  return (
    <Shell>
      <div>
        <h1 className="h1">{coach ? t('coachLoginTitle') : t('welcomeBack')}</h1>
        <p className="mut" style={{ marginTop: 10 }}>{coach ? t('coachLoginSub') : t('loginSub')}</p>
      </div>
      <form onSubmit={submit} style={{ display: 'contents' }}>
        <div className="fld"><label htmlFor="u">{t('username')}</label>
          <input id="u" className="in" placeholder={t('usernamePh')} value={username} onChange={(e) => setU(e.target.value)} autoCapitalize="none" autoCorrect="off" autoComplete="username" dir="ltr" /></div>
        <div className="fld"><label htmlFor="pw">{t('password')}</label>
          <input id="pw" className="in" type="password" placeholder={t('passwordPh')} value={password} onChange={(e) => setP(e.target.value)} autoComplete="current-password" dir="ltr" /></div>
        {err && <div className="err" role="alert">{err}</div>}
        <button className="btn" disabled={busy || !username || !password}>{busy ? t('loggingIn') : t('logIn')}</button>
      </form>
      {!coach && <div className="card"><p className="mut">{t('forgot')}</p></div>}
    </Shell>
  );
}
