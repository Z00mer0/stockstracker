// Termin sprzedaży przed końcem roku podatkowego (optymalizator podatku,
// utils/taxOptimizer.js).
import { settlementDate } from './pit38.js';
import { isTradingDay, marketOf } from './marketCalendar.js';

// Ostatni dzień sesji, w którym sprzedaż liczy się jeszcze do tego roku:
// przy dacie rozliczenia (domyślnie) GPW T+2, USA T+1 — rozliczenie musi
// przypaść najpóźniej 31 grudnia. Przy dacie zawarcia — ostatnia sesja roku.
export function lastSellDate(symbol, currency, year, basis = 'settlement') {
  const market = marketOf(symbol, currency || 'PLN');
  const end = `${year}-12-31`;
  const d = new Date(`${end}T12:00:00Z`);
  for (let i = 0; i < 20; i++, d.setUTCDate(d.getUTCDate() - 1)) {
    const iso = d.toISOString().slice(0, 10);
    if (!isTradingDay(iso, market)) continue;
    if (basis === 'trade' || settlementDate({ date: iso, symbol, currency }) <= end) return iso;
  }
  return null;
}
