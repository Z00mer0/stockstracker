import { useRef } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { useT } from '../context/LanguageContext';
import { useRefresh } from '../hooks/useRefresh.js';

/**
 * Toast shown when a new app version is waiting (PWA service worker).
 * Without it users keep running the previous build until they happen
 * to reload the tab.
 */
export default function UpdatePrompt() {
  const t = useT();
  const registration = useRef(null);
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_url, reg) { registration.current = reg ?? null; },
  });
  // Co godzinę i przy każdym powrocie do aplikacji: telefon trzyma ją w tle całymi
  // dniami, bez ponownego uruchomienia, więc sam zegar nie wystarczał. Odłożone
  // „Później” wraca przy następnym powrocie.
  useRefresh(() => {
    const reg = registration.current;
    if (!reg) return;
    if (reg.waiting) setNeedRefresh(true);
    reg.update().catch(() => {});
  }, 60 * 60 * 1000);

  // Biblioteka nie zawsze przeładowuje stronę po włączeniu nowej wersji („Odśwież” wyglądał
  // wtedy, jakby nic nie robił), więc robimy to sami; po 4 s także bez sygnału.
  function reload() {
    setNeedRefresh(false);
    navigator.serviceWorker.addEventListener('controllerchange', () => window.location.reload(), { once: true });
    setTimeout(() => window.location.reload(), 4000);
    updateServiceWorker(true);
  }

  if (!needRefresh) return null;

  return (
    <div style={{
      position: 'fixed', bottom: 'calc(var(--tabbar-h, 0px) + 20px)', left: '50%', transform: 'translateX(-50%)',
      zIndex: 9999, display: 'flex', alignItems: 'center', gap: 12,
      padding: '12px 16px', borderRadius: 12,
      background: 'var(--panel)', border: '1px solid var(--border-strong)',
      boxShadow: '0 12px 40px rgba(0,0,0,.5)', maxWidth: 'calc(100vw - 32px)',
    }}>
      <span style={{ fontSize: 13, color: 'var(--text)' }}>{t('pwa_update_available')}</span>
      <button onClick={reload} className="btn btn-primary" style={{ fontSize: 12 }}>
        {t('pwa_reload')}
      </button>
      <button onClick={() => setNeedRefresh(false)} className="btn" style={{ fontSize: 12 }}>
        {t('pwa_later')}
      </button>
    </div>
  );
}
