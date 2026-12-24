import { useEffect, useState } from 'react';
import { TriangleAlert } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { useT } from '../../context/LanguageContext';
import { missingRates } from '../../utils/missingRates.js';

// Kwoty w walucie bez kursu nie wchodzą do sum (excludeMissing) — pasek mówi o tym wprost.
export default function FxMissingBanner() {
  const t = useT();
  const { portfolio, cash, otherAssets, fxRates, fxStale } = useApp();
  // Na starcie są tylko stałe kursy głównych walut; chwilę czekamy na prawdziwe.
  const [waited, setWaited] = useState(false);
  useEffect(() => { const id = setTimeout(() => setWaited(true), 10_000); return () => clearTimeout(id); }, []);
  const missing = missingRates({ portfolio, cash, otherAssets }, fxRates);
  if (!missing.length || (fxStale === 'fallback' && !waited)) return null;
  return (
    <div role="status" className="flex items-center justify-center gap-2 border-b border-line bg-warn-soft px-4 py-1.5 text-small text-warn">
      <TriangleAlert size={14} aria-hidden className="shrink-0" />
      <span>{t('fx_missing').replace('{list}', missing.join(', '))}</span>
    </div>
  );
}
