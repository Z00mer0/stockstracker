import { useEffect, useMemo, useState } from 'react';
import { fundInfo, loadFundInfo } from '../services/fundInfo.js';

// { SYMBOL: karta ETF-u } dla podanych symboli; nowy obiekt, gdy dojdą dane.
export function useFundInfo(symbols) {
  const key = [...new Set(symbols.filter(Boolean))].sort().join(',');
  const [version, setVersion] = useState(0);
  const info = useMemo(
    () => Object.fromEntries(key.split(',').filter(fundInfo).map(s => [s, fundInfo(s)])),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key, version],
  );
  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    loadFundInfo(key.split(',')).then(() => {
      // także gdy dane dociągnął w międzyczasie inny element strony
      if (!cancelled && key.split(',').some(s => fundInfo(s) && !info[s])) setVersion(v => v + 1);
    }).catch(() => {});
    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return info;
}
