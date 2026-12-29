import { holdingsAt } from './investedAtDate.js';

// Sprzedaż z dnia, w którym tych akcji jeszcze nie było. Tylko gdy historia zgadza się
// z pozycją — przy niepełnej nie wiadomo, kiedy akcje kupiono.
export function soldBeforeBought(transactions, held, { symbol, qty, date }) {
  const now = holdingsAt(transactions).get(symbol);
  if (!now || now.oversold || Math.abs(now.qty - (held?.qty ?? 0)) > 1e-6) return false;
  return (holdingsAt(transactions, date).get(symbol)?.qty ?? 0) + 1e-6 < qty;
}

// true tylko, gdy źródło kursów odpowiedziało, że symbolu nie ma. Awaria nie blokuje zapisu.
export async function symbolUnknown(symbol) {
  try {
    const r = await fetch(`/api/quotes?symbols=${encodeURIComponent(symbol)}`, { signal: AbortSignal.timeout(5000) });
    return r.status === 404;
  } catch { return false; }
}
