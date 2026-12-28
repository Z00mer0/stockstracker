// Odtworzenie dawnej wartości portfela: pobranie kursów i zapis (obliczenia: utils/rebuildHistory.js).
import { api } from '../hooks/useApi.js';
import { loadDayRates, pause, pool } from './dayRates.js';
import { loadCloses } from './chartSeries.js';
import { isFundSymbol } from '../utils/funds.js';
import { localDate } from '../utils/localDate.js';
import { currenciesNeeded, fxDates, rebuildStatus, withRebuilt } from '../utils/rebuildHistory.js';

// Konto z kilkuletnią historią to ponad sto spółek: źródło ma limit zapytań na minutę, więc po odmowie czekamy, aż minie.
async function closes(symbol, range) {
  for (let left = 3; ; left--) {
    try { return await loadCloses(symbol, range); }
    catch (e) { if (left <= 1) throw e; await pause(e.limited ? 30_000 : 2000); }
  }
}

/** Zwraca true, gdy zapisano. Rzuca, gdy źródło notowań albo serwer nie odpowiada. */
export async function rebuildHistory(id, { rewritePortfolio, fxRates, onProgress = () => {} }) {
  const today = localDate();
  const { data } = await api.get(`/api/portfolios/${id}/data`);
  const status = rebuildStatus(data, today);
  if (!status || status.blocked.length) return false;

  const symbols = [...new Set(data.transactions.filter(t => /^(BUY|SELL)$/i.test(t.type ?? '') && t.symbol && t.kind !== 'cfd').map(t => t.symbol))].filter(s => !isFundSymbol(s));
  const range = Date.parse(status.from) > Date.now() - 4.9 * 365 * 864e5 ? '5y' : '10y';
  const held = new Set((data.portfolio?.holdings ?? []).map(h => h.symbol));
  const series = {}, missed = [];
  let ready = 0;
  await pool(symbols, 4, async symbol => {
    // Pojedyncza dawno sprzedana spółka bez odpowiedzi nie przekreśla wykresu: liczy się po cenach z transakcji.
    const found = await closes(symbol, range).catch(e => { missed.push(symbol); if (held.has(symbol) || missed.length > Math.max(2, symbols.length / 20)) throw e; return null; });
    if (found) series[symbol] = found;
    onProgress(++ready, symbols.length);
  });

  const foreign = new Set([...data.transactions.flatMap(t => [t.currency, t.cashCurrency]), ...Object.values(series).map(s => s.currency)]);
  const fx = await loadDayRates(currenciesNeeded(data.transactions, series), fxDates(data, status, series, today), foreign);
  for (const c of Object.keys(fx)) if (!Object.values(fx[c]).some(r => r > 0)) delete fx[c];

  // Dane mogły się w tym czasie zmienić, więc liczymy na świeżych.
  return rewritePortfolio(id, now => {
    const st = rebuildStatus(now, today);
    return st && !st.blocked.length ? withRebuilt(now, st, { series, fx, fxRates, today }) : null;
  });
}
