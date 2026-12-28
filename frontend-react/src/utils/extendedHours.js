import { isCryptoSymbol } from './crypto.js';

// Spółki i ETF-y z USA mają symbole bez przyrostka giełdy (AAPL, BRK-B).
export const usStockSymbols = positions => [...new Set(positions
  .filter(p => p.qty > 0 && p.assetType !== 'crypto' && !isCryptoSymbol(p.symbol) && /^[A-Z][A-Z-]{0,6}$/.test(p.symbol))
  .map(p => p.symbol))].sort();

// Pozycje z dopisanym `ext`: kurs poza sesją w walucie pozycji i zmiana od
// ostatniego zamknięcia. Reszta pól (kurs, wartość, zysk) zostaje z sesji.
export const withExtended = (positions, quotes) => positions.map(p => {
  const q = quotes[p.symbol];
  return q && p.price != null ? { ...p, ext: { session: q.session, pct: q.changePct, price: p.price * (1 + q.changePct / 100) } } : p;
});

// O ile zmieniłaby się wartość portfela po kursach spoza sesji, albo null.
export function extendedChange(positions, totalPLN) {
  const moved = positions.filter(p => p.ext && p.valuePLN != null);
  if (!moved.length || !(totalPLN > 0)) return null;
  const pln = moved.reduce((s, p) => s + p.valuePLN * p.ext.pct / 100, 0);
  return { session: moved[0].ext.session, pln, pct: pln / totalPLN * 100, total: totalPLN + pln };
}
