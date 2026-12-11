import { useEffect, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { api } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { Shell } from './Shell';

// Where "/" sends you: signed in -> your home, otherwise -> login.
export function Root() {
  const [to, setTo] = useState<string | null>(null);
  useEffect(() => { api('/api/auth/me').then((r) => setTo(r.ok ? (r.data.role === 'coach' ? '/coach' : '/home') : '/login')); }, []);
  return to ? <Navigate to={to} replace /> : null;
}

export function Placeholder({ role }: { role: 'coach' | 'client' }) {
  const { t } = useI18n(); const nav = useNavigate();
  const [ok, setOk] = useState<boolean | null>(null);
  useEffect(() => { api('/api/auth/me').then((r) => setOk(r.ok && r.data.role === role)); }, []);
  if (ok === false) return <Navigate to={role === 'coach' ? '/coach/login' : '/login'} replace />;
  if (ok === null) return null;
  return (
    <Shell>
      <p className="mut">{role === 'coach' ? t('comingCoach') : t('comingClient')}</p>
      <button className="btn sec" onClick={async () => { await api('/api/auth/logout', {}); nav(role === 'coach' ? '/coach/login' : '/login', { replace: true }); }}>{t('logOut')}</button>
    </Shell>
  );
}
