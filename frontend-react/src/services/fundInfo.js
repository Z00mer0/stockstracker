import { authHeader } from '../utils/auth.js';
import { lsSet } from '../utils/safeStorage.js';

// Karta ETF-u z serwera (etf_data.json): koszt, kraj, Acc/Dist, replikacja.
// Zapamiętana też w przeglądarce, żeby podatek od dywidend był dobry od pierwszego
// rysowania. null — sprawdzone, to nie ETF z listy.
const KEY = 'st_etf_info';
const TTL = 7 * 24 * 60 * 60 * 1000;

function read() {
  try {
    const c = JSON.parse(localStorage.getItem(KEY) || 'null');
    return c && Date.now() - c.ts < TTL ? c : { ts: Date.now(), data: {} };
  } catch { return { ts: Date.now(), data: {} }; }
}
let store = null;
const known = () => (store ??= read()).data;

export const fundInfo = symbol => known()[String(symbol ?? '').toUpperCase()] ?? null;

export async function loadFundInfo(symbols) {
  const missing = [...new Set(symbols.filter(Boolean).map(s => String(s).toUpperCase()))].filter(s => known()[s] === undefined);
  for (let i = 0; i < missing.length; i += 200) {
    const part = missing.slice(i, i + 200);
    const r = await fetch(`/api/etf-info?symbols=${encodeURIComponent(part.join(','))}`, { headers: authHeader(), signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const got = await r.json();
    for (const s of part) known()[s] = got[s] ?? null;
  }
  if (missing.length) lsSet(KEY, JSON.stringify(store));
}
