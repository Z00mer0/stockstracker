import { useMemo } from 'react';
import { useApp } from '../context/AppContext';
import { snapshotRows } from '../utils/capital.js';
import { twrSeries } from '../utils/historyStats.js';

// Akcje i gotówka bez wpłat i wypłat, dzień po dniu: [{ date, index }] — ta sama
// seria co „Największy spadek” w Analizie → Ryzyko.
export function useTwrSeries() {
  const { snapshots, transactions, fxRates, cash } = useApp();
  return useMemo(() => {
    const cashPLN = Object.entries(cash ?? {}).reduce((s, [c, a]) => s + (a || 0) * (fxRates[c] ?? 1), 0);
    return twrSeries(snapshotRows(snapshots, { transactions, fxRates, cashPLN }).filter(r => r.total > 0));
  }, [snapshots, transactions, fxRates, cash]);
}

// Okresy kart z tą serią (obsunięcie, porównanie z WIG20).
const DAYS = { '3M': 90, '6M': 180, '1R': 365 };
export const TWR_PERIODS = [...Object.keys(DAYS), 'MAX'];
export const periodStart = period => (DAYS[period] ? new Date(Date.now() - DAYS[period] * 86400000).toISOString().slice(0, 10) : '');
