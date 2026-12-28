import { useMemo } from 'react';
import { useApp } from '../context/AppContext';
import { rebaseRows, snapshotRows } from '../utils/capital.js';
import { twrSeries } from '../utils/historyStats.js';

// Akcje i gotówka bez wpłat i wypłat, w walucie portfela, dzień po dniu: [{ date, index }] — ta sama
// seria co „Największy spadek” w Analizie → Ryzyko.
export function useTwrSeries() {
  const rows = useFlowRows();
  return useMemo(() => twrSeries(rows), [rows]);
}

// Wartość i wpłaty netto dzień po dniu, w złotych po dzisiejszym kursie waluty portfela (rebaseRows).
export function useFlowRows() {
  const { snapshots, transactions, fxRates, cash, displayCurrency } = useApp();
  return useMemo(() => {
    const cashPLN = Object.entries(cash ?? {}).reduce((s, [c, a]) => s + (a || 0) * (fxRates[c] ?? 1), 0);
    return rebaseRows(snapshotRows(snapshots, { transactions, fxRates, cashPLN, base: displayCurrency }), displayCurrency, fxRates).filter(r => r.total > 0);
  }, [displayCurrency, snapshots, transactions, fxRates, cash]);
}

// Okresy kart z tą serią (obsunięcie, porównanie z WIG20).
const DAYS = { '3M': 90, '6M': 180, '1R': 365 };
export const TWR_PERIODS = [...Object.keys(DAYS), 'MAX'];
export const periodStart = period => (DAYS[period] ? new Date(Date.now() - DAYS[period] * 86400000).toISOString().slice(0, 10) : '');
