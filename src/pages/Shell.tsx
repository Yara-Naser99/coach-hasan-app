import type { ReactNode } from 'react';
import { useI18n } from '../lib/i18n';

export function Shell({ children }: { children: ReactNode }) {
  const { lang, setLang, t } = useI18n();
  return (
    <div className="ph">
      <div className="top">
        <button className="tog" onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')} aria-label="EN / ع">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18" /></svg>
          {t('toggle')}
        </button>
      </div>
      <div className="main">{children}</div>
    </div>
  );
}
