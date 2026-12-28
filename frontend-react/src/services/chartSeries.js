import { sessionDate } from '../utils/sessionDate.js';

// Serie cen z Yahoo (przez /api/chart) pamiętane do odświeżenia aplikacji —
// te same notowania biorą korelacje, ryzyko straty i test kryzysów.
const cache = new Map();

// Odpowiedź Yahoo /chart → [{ date, price }] rosnąco; cena skorygowana
// o dywidendy i splity, gdy Yahoo ją podaje.
export function chartPoints(data) {
  const result = data?.chart?.result?.[0];
  const ts = result?.timestamp ?? [];
  const prices = result?.indicators?.adjclose?.[0]?.adjclose ?? result?.indicators?.quote?.[0]?.close ?? [];
  return ts
    .map((s, i) => ({ date: sessionDate(s, result?.meta), price: prices[i] }))
    .filter(p => p.price > 0);
}

function cached(key, load) {
  if (!cache.has(key)) cache.set(key, load().catch(e => { cache.delete(key); throw e; }));
  return cache.get(key);
}

const getJson = async url => {
  const r = await fetch(url, { signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
};

export const loadSeries = (symbol, range, interval = '1d') => cached(`${symbol}|${range}|${interval}`,
  async () => chartPoints(await getJson(`/api/chart?symbol=${encodeURIComponent(symbol)}&interval=${interval}&range=${range}`)));

// Kursy zamknięcia po splitach, bez korekty o dywidendy (te są osobno w transakcjach), z walutą
// notowań. null — źródło nie zna symbolu; błąd — źródło nie odpowiada.
export const loadCloses = (symbol, range) => cached(`${symbol}|${range}|close`, async () => {
  const r = await fetch(`/api/chart?symbol=${encodeURIComponent(symbol)}&interval=1d&range=${range}`, { signal: AbortSignal.timeout(20000) });
  const data = await r.json().catch(() => null);
  if (!r.ok) {
    if (/HTTP (400|404)/.test(data?.error ?? '')) return null;
    throw Object.assign(new Error(`HTTP ${r.status}`), { limited: r.status === 429 || /HTTP 429/.test(data?.error ?? '') });
  }
  const result = data?.chart?.result?.[0], closes = result?.indicators?.quote?.[0]?.close ?? [];
  const raw = result?.meta?.currency, pence = raw === 'GBp' || raw === 'GBX';
  const points = (result?.timestamp ?? []).map((s, i) => ({ date: sessionDate(s, result.meta), price: pence ? closes[i] / 100 : closes[i] })).filter(p => p.price > 0);
  return points.length && raw ? { currency: pence ? 'GBP' : raw, points } : null;
});

export const loadWig = () => cached('WIG', async () => {
  const pts = await getJson('/api/bench-pl?s=WIG');
  return Array.isArray(pts) ? pts : [];
});

// { SYMBOL: punkty } — symbole, których nie udało się pobrać, są pominięte.
export async function loadMany(symbols, range, interval) {
  const res = await Promise.allSettled(symbols.map(s => loadSeries(s, range, interval)));
  return Object.fromEntries(symbols.flatMap((s, i) => (res[i].status === 'fulfilled' && res[i].value.length ? [[s, res[i].value]] : [])));
}
