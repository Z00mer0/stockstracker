import { useMemo } from 'react';
import { useApp } from '../context/AppContext';
import { isAggregateView } from '../utils/portfolioView.js';
import { computePortfolioValue } from '../utils/portfolioValue.js';
import { localDate } from '../utils/localDate.js';
import { withLiveDay } from '../utils/valueHistory.js';

// Zapisy wartości z dzisiejszą wartością na żywo — dla Historii i Raportu, żeby
// kończyły się tą samą kwotą co Start. enrichPosition: z usePortfolioMetrics strony.
export function useLiveSnapshots(enrichPosition) {
  const { snapshots, portfolio, cash, transactions, fxRates, activePortfolioId } = useApp();
  const positions = portfolio.map(p => enrichPosition(p));
  const cashPLN = Object.entries(cash ?? {}).reduce((s, [c, a]) => s + (a || 0) * (fxRates[c] ?? 1), 0);
  const v = computePortfolioValue(positions, snapshots, cashPLN);
  // Do grosza: enrichPosition jest nowe przy każdym renderze, a wynik ma się zmieniać tylko z kwotą.
  const total = v.pricesLoaded && v.totalValue > 0 ? Math.round(v.totalValue * 100) / 100 : null;
  const invested = Math.round(positions.reduce((s, p) => s + (p.costPLNNow ?? 0), 0) * 100) / 100;
  return useMemo(() => (snapshots.length ? withLiveDay(snapshots, {
    total, invested, holdings: portfolio, cash, transactions, fxRates, today: localDate(), aggregate: isAggregateView(activePortfolioId),
  }) : snapshots), [snapshots, total, invested, portfolio, cash, transactions, fxRates, activePortfolioId]);
}
