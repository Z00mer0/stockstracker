import { useEffect, useState } from 'react';
import { WifiOff } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { useLanguage, useT } from '../../context/LanguageContext';
import { lastKnownDate } from '../../utils/lastKnown.js';
import { dataUrlFor } from '../../utils/portfolioView.js';

// Bez sieci portfel pochodzi z ostatniej udanej odpowiedzi zapisanej przez
// service worker (sw.js, cache „api-last-known") — pasek mówi o tym wprost,
// żeby nikt nie wziął wczorajszych wartości za bieżące.
export default function OfflineBanner() {
  const t = useT();
  const { locale } = useLanguage();
  const { activePortfolioId, groups } = useApp();
  const url = dataUrlFor(activePortfolioId, groups);
  const [at, setAt] = useState(null);
  const [offline, setOffline] = useState(() => typeof navigator !== 'undefined' && navigator.onLine === false);
  useEffect(() => {
    const on = () => setOffline(false);
    const off = () => setOffline(true);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);
  useEffect(() => {
    if (!offline) return undefined;
    let current = true;
    setAt(null);
    lastKnownDate(url).then(d => { if (current) setAt(d); });
    return () => { current = false; };
  }, [offline, url]);
  if (!offline) return null;
  const date = at?.toLocaleString(locale, { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  return (
    <div role="status" className="flex items-center justify-center gap-2 border-b border-line bg-warn-soft px-4 py-1.5 text-small text-warn">
      <WifiOff size={14} aria-hidden />
      <span>{date ? t('offline_banner_at').replace('{date}', date) : t('offline_banner')}</span>
    </div>
  );
}
