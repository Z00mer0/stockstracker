// „Ty vs indeks": wynik portfela obok wyniku tych samych wpłat i wypłat w indeksie,
// w tych samych dniach. bench: [{ date, price }] — notowania indeksu (rosnąco).
import { annualPct, returnSeries } from './historyStats.js';

// Ostatnia cena z dnia ≤ date (null, gdy indeks jeszcze nie notowany).
export function priceAt(bench, date) {
  let lo = 0, hi = bench.length - 1, found = null;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (bench[mid].date <= date) { found = bench[mid].price; lo = mid + 1; } else hi = mid - 1;
  }
  return found;
}

// Indeks notowany w USD (S&P 500, NASDAQ, MSCI World) przeliczony na złote
// kursem z dnia — dla inwestora z Polski to jest realna alternatywa.
//   fxSeries: [{ date, rate }] rosnąco; bez kursu z dnia ≤ date bierzemy
//   najstarszy znany (fallback — lepszy niż mieszanie walut).
export function benchInPLN(bench, fxSeries) {
  if (!fxSeries.length) return bench;
  const fx = fxSeries.map(f => ({ date: f.date, price: f.rate }));
  return bench.map(p => ({ date: p.date, price: p.price * (priceAt(fx, p.date) ?? fx[0].price) }));
}

// Indeks w walucie portfela: `ccy` — waluta notowań indeksu, `base` — portfela.
// Kursy z zapisów wartości, a gdy ich nie ma — dzisiejszy.
export function benchInBase(bench, ccy, base, snapshots, fxRates) {
  if (ccy === base) return bench;
  const of = (fx, c) => (c === 'PLN' ? 1 : fx?.[c]);
  const rates = snapshots.filter(s => of(s.fx, ccy) > 0 && of(s.fx, base) > 0)
    .map(s => ({ date: s.date, rate: of(s.fx, ccy) / of(s.fx, base) })).sort((a, b) => a.date.localeCompare(b.date));
  return benchInPLN(bench, rates.length ? rates : [{ date: '1970-01-01', rate: (of(fxRates, ccy) ?? 1) / (of(fxRates, base) ?? 1) }]);
}

// Zysk dzień po dniu, gdyby te same pieniądze pracowały w indeksie: na początku tyle, ile wart był
// portfel, potem każda wpłata kupuje indeks, a wypłata go sprzedaje po kursie z tego dnia. Gdy wypłata
// jest większa niż to, co w indeksie zostało, wypłacamy wszystko.
//   rows: [{ date, total, capital }] rosnąco, w walucie notowań `bench`. null — indeks bez kursu z początku.
export function profitInIndex(rows, bench) {
  const first = rows.length ? priceAt(bench, rows[0].date) : null;
  if (!(first > 0)) return null;
  let units = rows[0].total / first, paid = rows[0].total;
  return rows.map((r, i) => {
    const price = priceAt(bench, r.date), flow = Math.max(flowOf(rows, i), -units * price);
    units += flow / price;
    paid += flow;
    return units * price - paid;
  });
}

const flowOf = (rows, i) => (i && rows[i].capital != null && rows[i - 1].capital != null ? rows[i].capital - rows[i - 1].capital : 0);

/** Zysk w indeksie obok returnSeries tego samego okresu: linia z tym samym zyskiem sprzed pierwszego zapisu. */
export function indexProfit(rows, bench, series) {
  const values = profitInIndex(rows, bench);
  return values && values.map(v => v + series[0].profit);
}

/** Portfel i te same wpłaty w indeksie: łącznie, rocznie i rok po roku (%, do tej samej kwoty).
 *  rows: [{ date, total, capital }] rosnąco, w walucie notowań `bench`. */
export function compareWithBenchmark(rows, bench, { whole = false } = {}) {
  const pts = rows.filter(p => p.total != null && priceAt(bench, p.date) != null);
  if (pts.length < 2) return null;
  const compare = (list, opts) => {
    const series = returnSeries(list, opts), last = series.at(-1), profit = indexProfit(list, bench, series).at(-1);
    const idx = last.base > 0 ? profit / last.base * 100 : null;
    return { you: last.pct, bench: idx, diff: last.pct != null && idx != null ? last.pct - idx : null, gap: profit - last.profit };
  };
  const all = compare(pts, { whole: whole && pts.length === rows.length });

  // Rok po roku: od ostatniego punktu poprzedniego roku (albo pierwszego
  // punktu okresu) do ostatniego punktu danego roku.
  const years = [];
  let start = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], nextYear = pts[i + 1]?.date.slice(0, 4);
    if (nextYear === p.date.slice(0, 4)) continue;
    if (i > start) years.push({
      year: Number(p.date.slice(0, 4)), from: pts[start].date, to: p.date,
      partial: (start === 0 && pts[0].date.slice(5) > '01-07') || (i === pts.length - 1 && p.date.slice(5) < '12-24'),
      ...compare(pts.slice(start, i + 1)),
    });
    start = i;
  }
  return {
    from: pts[0].date, to: pts.at(-1).date,
    you: all.you, bench: all.bench, diff: all.diff,
    // Tylko dla całej historii: przy krótszej stopa roczna obok wyniku okresu wyglądała na błąd.
    youCagr: whole ? annualPct(pts) : null, benchCagr: whole ? annualPct(pts, pts.at(-1).total + all.gap) : null,
    years: years.reverse(),
  };
}
