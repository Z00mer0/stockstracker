// Odtworzenie dawnej wartości portfela: pobranie kursów i zapis (obliczenia: utils/rebuildHistory.js).
import { api } from '../hooks/useApi.js';
import { fetchFxRates } from '../hooks/useFxBreakdown.js';
import { loadCloses } from './chartSeries.js';
import { isFundSymbol } from '../utils/funds.js';
import { localDate } from '../utils/localDate.js';
import { currenciesNeeded, fxDates, rebuildStatus, withRebuilt } from '../utils/rebuildHistory.js';

const pause = ms => new Promise(r => setTimeout(r, ms));

// Po kilka naraz: źródło notowań ogranicza liczbę zapytań na minutę.
async function pool(items, size, work) {
  const queue = [...items];
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => { while (queue.length) await work(queue.shift()); }));
}

/** Zwraca true, gdy zapisano. Rzuca, gdy źródło notowań albo serwer nie odpowiada. */
export async function rebuildHistory(id, { rewritePortfolio, fxRates, onProgress = () => {} }) {
  const today = localDate();
  const { data } = await api.get(`/api/portfolios/${id}/data`);
  const status = rebuildStatus(data, today);
  if (!status || status.blocked.length) return false;

  const symbols = [...new Set(data.transactions.filter(t => /^(BUY|SELL)$/i.test(t.type ?? '') && t.symbol).map(t => t.symbol))].filter(s => !isFundSymbol(s));
  const range = Date.parse(status.from) > Date.now() - 4.9 * 365 * 864e5 ? '5y' : '10y';
  const series = {};
  let ready = 0;
  await pool(symbols, 4, async symbol => {
    const found = await loadCloses(symbol, range).catch(() => pause(2000).then(() => loadCloses(symbol, range)));
    if (found) series[symbol] = found;
    onProgress(++ready, symbols.length);
  });

  const days = fxDates(data, status, series, today), fx = {}, jobs = [];
  for (const c of currenciesNeeded(data.transactions, series)) for (let i = 0; i < days.length; i += 400) jobs.push([c, days.slice(i, i + 400)]);
  await pool(jobs, 3, async ([c, part]) => { const got = await fetchFxRates(c, part); fx[c] = { ...fx[c], ...got }; });
  const foreign = new Set([...data.transactions.map(t => t.currency), ...Object.values(series).map(s => s.currency)]);
  for (const c of Object.keys(fx)) if (!Object.values(fx[c]).some(r => r > 0)) {
    if (foreign.has(c)) throw new Error(`brak kursów ${c}`);
    delete fx[c];
  }

  // Dane mogły się w tym czasie zmienić, więc liczymy na świeżych.
  return rewritePortfolio(id, now => {
    const st = rebuildStatus(now, today);
    return st && !st.blocked.length ? withRebuilt(now, st, { series, fx, fxRates, today }) : null;
  });
}
