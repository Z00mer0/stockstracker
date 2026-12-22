import { authHeader } from '../utils/auth.js';

// Fetches a { date: rate } map for one currency in a single batched backend call.
// Backend caches historical rates permanently in Postgres.
export async function fetchFxRates(currency, dates) {
  const base = import.meta.env.VITE_API_URL ?? '';
  try {
    const res = await fetch(
      `${base}/api/fx-rate?currency=${currency}&dates=${encodeURIComponent([...dates].join(','))}`,
      { headers: authHeader(), signal: AbortSignal.timeout(20000) }
    );
    if (!res.ok) return {};
    const json = await res.json();
    return json?.rates || {};
  } catch {
    return {};
  }
}

// Zysk w zł rozbity na część ze spółki i część z waluty (sumują się dokładnie):
//   spółka = ilość × (cena − średnia) × kurs z zakupu
//   waluta = ilość × cena × (kurs dziś − kurs z zakupu)
export function fxDecompose({ qty, price, avgPrice, purchaseFx, currentFx }) {
  const stockPLN = qty * (price - avgPrice) * purchaseFx;
  const fxPLN = qty * price * (currentFx - purchaseFx);
  return { stockPLN, fxPLN, totalPLN: stockPLN + fxPLN };
}

// Rozkład dla tabeli walut w Analizie, z tych samych liczb co portfel i okno
// spółki (koszt po kursach z dni zakupu trzymanych akcji). Wcześniej tabela
// liczyła kurs zakupu osobno, ważony liczbą akcji i razem z partiami dawno
// sprzedanymi, więc pokazywała inny wpływ waluty niż portfel.
// base: waluta portfela — kursy i kwoty w niej (dla złotego bez zmian).
export function fxBreakdown(positions, fxRates, base = 'PLN') {
  const now = fxRates[base] ?? 1;
  const out = {};
  for (const p of positions) {
    const cost = (p.qty ?? 0) * (p.avgPrice ?? 0);
    if (p.fxEffectPLN == null || !(cost > 0) || !(p.costPLN > 0)) continue;
    const purchaseFx = p.costPLN / cost / now, currentFx = (fxRates[p.currency] ?? 1) / now;
    out[p.symbol] = {
      symbol: p.symbol, currency: p.currency, purchaseFx, currentFx,
      assetReturn: (p.price / p.avgPrice - 1) * 100,
      fxReturn: (currentFx / purchaseFx - 1) * 100,
      totalReturn: (p.stockEffectPLN + p.fxEffectPLN) / p.costPLN * 100,
      stockPLN: p.stockEffectPLN / now, fxPLN: p.fxEffectPLN / now, totalPLN: (p.stockEffectPLN + p.fxEffectPLN) / now,
    };
  }
  return out;
}
