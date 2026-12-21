import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Sparkles, X } from 'lucide-react';
import { useT } from '../context/LanguageContext';
import { localDate } from '../utils/localDate.js';
import { defaultWrappedYear } from '../utils/yearWrapped.js';

// Dashboard, od grudnia do końca stycznia: zaproszenie do podsumowania roku.
// Zamknięcie zapamiętane na dany rok (na tym urządzeniu).
export default function WrappedBanner({ compact = false }) {
  const t = useT();
  const navigate = useNavigate();
  const today = localDate();
  const month = today.slice(5, 7);
  const year = defaultWrappedYear(today);
  const key = `myfund_wrapped_dismissed_${year}`;
  const [hidden, setHidden] = useState(() => { try { return localStorage.getItem(key) === '1'; } catch { return false; } });
  if ((month !== '12' && month !== '01') || hidden) return null;
  const dismiss = () => { setHidden(true); try { localStorage.setItem(key, '1'); } catch { /* bez pamięci */ } };
  if (compact) {
    return (
      <div className="mb-4 flex items-center rounded-card border border-line bg-[color-mix(in_oklab,var(--accent),var(--panel)_78%)]">
        <button type="button" onClick={() => navigate(`/wrapped?y=${year}`)} className="flex min-h-[60px] min-w-0 flex-1 items-center gap-3 py-2.5 pl-4 text-left">
          <Sparkles size={20} aria-hidden className="shrink-0 text-accent-text" />
          <span className="min-w-0 flex-1">
            <span className="block text-[15px] font-semibold leading-tight text-fg">{t('wrp_banner_title').replace('{year}', year)}</span>
            <span className="mt-0.5 block truncate text-[13px] leading-tight text-dim">{t('wrp_banner_desc')}</span>
          </span>
        </button>
        <button type="button" onClick={dismiss} aria-label={t('wrp_banner_dismiss')} className="grid h-11 w-11 shrink-0 place-items-center text-dim"><X size={18} /></button>
      </div>
    );
  }
  return (
    <div className="mb-4 flex items-center gap-3 rounded-card-sm p-4 text-white"
      style={{ background: 'linear-gradient(120deg, #6366f1, #a855f7 55%, #ec4899)' }}>
      <Sparkles size={22} aria-hidden className="shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="font-bold">{t('wrp_banner_title').replace('{year}', year)}</p>
        <p className="text-small opacity-90">{t('wrp_banner_desc')}</p>
      </div>
      <button type="button" onClick={() => navigate(`/wrapped?y=${year}`)}
        className="shrink-0 rounded-full bg-white px-4 py-2 text-small font-bold text-[#4338ca]">{t('wrp_banner_open')}</button>
      <button type="button" onClick={dismiss} aria-label={t('wrp_banner_dismiss')} className="shrink-0 rounded-full p-1 opacity-80 hover:opacity-100">
        <X size={18} />
      </button>
    </div>
  );
}
