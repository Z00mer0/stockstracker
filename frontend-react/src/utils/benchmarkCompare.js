// „Ty vs indeks": stopa zwrotu ważona czasem (TWR, bez wpłat i wypłat)
// porównana z indeksem w tych samych datach — łącznie, rocznie (CAGR) i per rok
// kalendarzowy.
//
//   series: [{ date, index }]  — indeks TWR z historyStats (rosnąco)
//   bench:  [{ date, price }]  — notowania indeksu (rosnąco)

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

/** Zysk portfela od pierwszego dnia, bez wpłat i wypłat. */
export function profitSince(rows) {
  let sum = 0;
  return rows.map((r, i) => (sum += i ? r.total - rows[i - 1].total - flowOf(rows, i) : 0));
}

const flowOf = (rows, i) => (i && rows[i].capital != null && rows[i - 1].capital != null ? rows[i].capital - rows[i - 1].capital : 0);

const pct = (a, b) => (a != null && b != null && b > 0 ? (a / b - 1) * 100 : null);

export function compareWithBenchmark(series, bench) {
  const pts = series.filter(p => priceAt(bench, p.date) != null);
  if (pts.length < 2) return null;
  const first = pts[0], last = pts[pts.length - 1];
  const b0 = priceAt(bench, first.date), b1 = priceAt(bench, last.date);
  const you = pct(last.index, first.index);
  const idx = pct(b1, b0);
  const days = (new Date(last.date) - new Date(first.date)) / 86400000;
  const cagr = r => (days >= 365 && r != null && r > -100 ? (Math.pow(1 + r / 100, 365 / days) - 1) * 100 : null);

  // Rok po roku: od ostatniego punktu poprzedniego roku (albo pierwszego
  // punktu okresu) do ostatniego punktu danego roku.
  const years = [];
  let start = first;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], nextYear = pts[i + 1]?.date.slice(0, 4);
    if (nextYear === p.date.slice(0, 4)) continue;
    const y = Number(p.date.slice(0, 4));
    const yYou = pct(p.index, start.index);
    const yIdx = pct(priceAt(bench, p.date), priceAt(bench, start.date));
    years.push({
      year: y, from: start.date, to: p.date,
      partial: (start === first && first.date.slice(5) > '01-07') || (i === pts.length - 1 && p.date.slice(5) < '12-24'),
      you: yYou, bench: yIdx, diff: yYou != null && yIdx != null ? yYou - yIdx : null,
    });
    start = p;
  }
  return {
    from: first.date, to: last.date,
    you, bench: idx, diff: you - idx,
    youCagr: cagr(you), benchCagr: cagr(idx),
    years: years.reverse(),
    chart: pts.map(p => ({ date: p.date, you: pct(p.index, first.index), bench: pct(priceAt(bench, p.date), b0) })),
  };
}
