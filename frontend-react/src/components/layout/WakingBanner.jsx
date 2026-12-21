import { useEffect, useState } from 'react';
import { RefreshCw, WifiOff } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { useT } from '../../context/LanguageContext';
import { Spinner } from '../ui';

// Serwer długo nie odpowiada: mówimy, co się dzieje, zamiast zostawiać
// szkielet bez słowa. `stale` — na ekranie są dane z ostatniej wizyty.
const DELAY_MS = 2500;

export default function WakingBanner() {
  const t = useT();
  const { loading, stale, error, refresh, portfolio } = useApp();
  const waiting = loading && (stale || !portfolio.length);
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!waiting) { setSlow(false); return undefined; }
    const id = setTimeout(() => setSlow(true), DELAY_MS);
    return () => clearTimeout(id);
  }, [waiting]);

  const failed = stale && error && !loading;
  // Bez internetu mówi o tym OfflineBanner.
  if ((!slow && !failed) || navigator.onLine === false) return null;
  return (
    <div role="status" className="flex items-center justify-center gap-2.5 border-b border-line bg-panel-2 px-4 py-2 text-[13px] leading-snug text-dim">
      {failed ? <WifiOff size={15} aria-hidden className="shrink-0" /> : <Spinner size="sm" className="shrink-0" />}
      <span>{t(failed ? 'wake_failed' : stale ? 'wake_stale' : 'wake_first')}</span>
      {failed && (
        <button type="button" onClick={() => refresh()} className="flex min-h-8 shrink-0 items-center gap-1 font-semibold text-accent-text">
          <RefreshCw size={14} aria-hidden /> {t('wake_retry')}
        </button>
      )}
    </div>
  );
}
