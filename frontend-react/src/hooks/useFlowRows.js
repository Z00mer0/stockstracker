import { useMemo } from 'react';
import { useApp } from '../context/AppContext';
import { rebaseRows, snapshotRows } from '../utils/capital.js';

// Wartość i wpłaty netto dzień po dniu, w złotych po dzisiejszym kursie waluty portfela (rebaseRows).
// live: zapisy z dzisiejszą wartością (useLiveSnapshots) — wtedy koniec zgadza się z resztą strony.
export function useFlowRows(live) {
  const { snapshots: saved, transactions, fxRates, cash, displayCurrency } = useApp();
  const snapshots = live ?? saved;
  return useMemo(() => {
    const cashPLN = Object.entries(cash ?? {}).reduce((s, [c, a]) => s + (a || 0) * (fxRates[c] ?? 1), 0);
    return rebaseRows(snapshotRows(snapshots, { transactions, fxRates, cashPLN, base: displayCurrency }), displayCurrency, fxRates).filter(r => r.total != null);
  }, [displayCurrency, snapshots, transactions, fxRates, cash]);
}

// Okresy kart z tymi danymi (obsunięcie, porównanie z WIG20).
const DAYS = { '3M': 90, '6M': 180, '1R': 365 };
export const CARD_PERIODS = [...Object.keys(DAYS), 'MAX'];
export const periodStart = period => (DAYS[period] ? new Date(Date.now() - DAYS[period] * 86400000).toISOString().slice(0, 10) : '');
