import { useState } from 'react';
import { useI18n } from '../lib/i18n';
import { copyText, Sheet, useToast } from './common';
import { firstName, whatsapp } from '../lib/format';

type P = { name: string; phone: string; lang: 'ar' | 'en'; path: string };

/** Message in the trainee's language, with the real one-time link. */
export function inviteMessage(tr: (k: any, v?: any) => string, kind: 'setup' | 'reset', p: P) {
  const link = location.origin + p.path;
  return { link, text: tr(kind === 'setup' ? 'inviteText' : 'resetText', { name: firstName(p.name), link }) };
}

function Actions({ kind, p }: { kind: 'setup' | 'reset'; p: P }) {
  const { t } = useI18n(); const toast = useToast();
  // The message goes out in the trainee's language, whatever language the coach's screen is in.
  const { lang: _ui } = useI18n();
  const tr = useTranslator(p.lang);
  const { link, text } = inviteMessage(tr, kind, p);
  return (
    <div className="row">
      <button className="b2" onClick={async () => { if (await copyText(link)) toast(t('copied')); }}>{t('copyLink')}</button>
      <a className="b2 pri" href={whatsapp(p.phone, text)} target="_blank" rel="noreferrer">{t('sendWhatsapp')}</a>
    </div>
  );
}

import { dictFor } from '../lib/i18n';
function useTranslator(lang: 'ar' | 'en') { return (k: any, v?: Record<string, string | number>) => dictFor(lang, k, v); }

export function InviteSheet({ onDone, ...p }: P & { onDone: () => void }) {
  const { t } = useI18n();
  const tr = useTranslator(p.lang);
  return (
    <Sheet>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, paddingTop: 4 }}>
        <div className="ok-badge">✓</div>
        <h2 className="stitle">{p.name} {t('added')}</h2>
        <p className="mutc" style={{ textAlign: 'center' }}>{t('sendInvite')}</p>
      </div>
      <div className="msg" dir={p.lang === 'ar' ? 'rtl' : 'ltr'}>{tr('inviteTextPreview', { name: firstName(p.name) })}</div>
      <Actions kind="setup" p={p} />
      <button className="scancel" onClick={onDone}>{t('done')}</button>
    </Sheet>
  );
}

export function LinkSheet({ client, onClose }: { client: { id: string; name: string; phone: string; lang: 'ar' | 'en'; has_login: boolean }; onClose: () => void }) {
  const { t } = useI18n();
  const [link, setLink] = useState<{ kind: 'setup' | 'reset'; path: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const tr = useTranslator(client.lang);
  const make = async () => {
    setBusy(true);
    const { api } = await import('../lib/api');
    const r = await api(`/api/coach/clients/${client.id}/link`, {});
    setBusy(false);
    if (r.ok) setLink(r.data);
  };
  const first = firstName(client.name);
  return (
    <Sheet onClose={onClose}>
      <div className="row"><h2 className="stitle">{t(client.has_login ? 'recoverPassword' : 'recoverSetup')}</h2><button className="scancel" onClick={onClose}>{t('close')}</button></div>
      <p className="mutc">{client.has_login ? t('resetExplain', { name: client.name }) : t('setupExplain', { name: client.name })}</p>
      {link ? (
        <>
          <div className="msg" dir={client.lang === 'ar' ? 'rtl' : 'ltr'}>{tr(link.kind === 'setup' ? 'inviteText' : 'resetText', { name: first, link: '[…]' }).replace('[…]', link.kind === 'setup' ? tr('linkHint') : tr('linkHint'))}</div>
          <p className="mutc">{t('linkNote')}</p>
          <Actions kind={link.kind} p={{ ...client, path: link.path }} />
        </>
      ) : <button className="b2 pri" style={{ flex: 'none', minHeight: 52 }} disabled={busy} onClick={make}>{t('makeLink')}</button>}
    </Sheet>
  );
}
