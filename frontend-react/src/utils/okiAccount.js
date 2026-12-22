import { OKI_LIMIT, OKI_RATE } from './okiCalc.js';

// Podatek od wartości aktywów na OKI (ustawa z 3.07.2026, od 1.01.2027).
// Do 100 000 zł średniej wartości zwolnione są tylko aktywa kwalifikowane:
// akcje spółek z kapitałem w złotych, fundusze z co najmniej 70% takich
// aktywów, środki w złotych. Pozostałe (np. akcje z USA, ETF na S&P 500)
// są opodatkowane od pierwszej złotówki.

// ETF-y z GPW na polskie indeksy i polskie obligacje.
const PL_ETF = /^ETF(B?W20|BM40|BS80|MWIG|SWIG|BTBSP|BCASH|PZUW20)/;

// Przybliżenie z samego symbolu — waluty kapitału zakładowego nie znamy.
export function isQualified(symbol, currency) {
  const s = String(symbol ?? '').toUpperCase();
  if (!s) return currency === 'PLN';
  if (!s.endsWith('.WA')) return false;
  return s.startsWith('ETF') ? PL_ETF.test(s) : true;
}

// Udział aktywów kwalifikowanych (0–1); null — brak wyceny.
//   positions: [{ symbol, currency, valuePLN }], cash: { PLN: 100, USD: 5 }
export function qualifiedShare(positions, cash = {}, fxRates = {}) {
  let all = 0, ok = 0;
  const add = (v, q) => { if (v > 0) { all += v; if (q) ok += v; } };
  for (const p of positions) add(p.valuePLN, isQualified(p.symbol, p.currency));
  for (const [ccy, amount] of Object.entries(cash)) add((amount || 0) * (fxRates[ccy] ?? 1), ccy === 'PLN');
  return all > 0 ? ok / all : null;
}

// Roczny podatek od średniej wartości konta przy danym udziale kwalifikowanych.
export function okiAssetTax(meanValue, share, { limit = OKI_LIMIT, rate = OKI_RATE } = {}) {
  const qualified = meanValue * share;
  return (meanValue - qualified + Math.max(0, qualified - limit)) * rate;
}

// Średnia z zapisanych dni roku (dni bez zapisu — jak ostatni znany).
export function yearAverage(snapshots, year, today) {
  const rows = [...snapshots].filter(s => s.total != null && s.date <= today).sort((a, b) => a.date.localeCompare(b.date));
  const from = Date.parse(`${year}-01-01T12:00:00Z`);
  const to = Math.min(Date.parse(`${year}-12-31T12:00:00Z`), Date.parse(`${today}T12:00:00Z`));
  let i = 0, last = null, sum = 0, n = 0;
  for (let ts = from; ts <= to; ts += 86400000) {
    const d = new Date(ts).toISOString().slice(0, 10);
    while (i < rows.length && rows[i].date <= d) last = rows[i++].total;
    if (last != null) { sum += last; n++; }
  }
  return n ? { mean: sum / n, days: n } : null;
}
