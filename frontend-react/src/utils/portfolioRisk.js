// Ryzyko OBECNEGO portfela policzone na historii notowań jego składników
// (symulacja historyczna): VaR, średnia strata w ogonie, udział pozycji
// w ryzyku i zachowanie w dawnych kryzysach, z ruchem walut wobec waluty portfela.
//
//   assets: [{ symbol, value, points: [{date, price}], fx?: [{date, price}] }]
//     value — wartość w PLN; fx — kurs waluty do waluty portfela (brak = ta sama)

export const MIN_DAYS = 120;
export const MIN_DAYS_MONTH = 250;
const MONTH = 21;                 // sesji w miesiącu
const MIN_AVAILABLE = 0.5;        // część wyceny, która musi mieć notowania danego dnia

// Kolejne stopy dzienne portfela przy dzisiejszych wagach. Papier, którego
// jeszcze nie było na giełdzie, zastępuje reszta portfela. `total` — cały
// portfel z gotówką i papierami bez notowań (te liczą się jako bez zmian).
export function simulateReturns(assets, total) {
  const used = assets.filter(a => a.value > 0 && a.points.length >= MIN_DAYS);
  const covered = used.reduce((s, a) => s + a.value, 0);
  if (!(covered > 0) || !(total > 0)) return { days: [], used, covered: 0 };
  const dates = [...new Set(used.flatMap(a => a.points.map(p => p.date)))].sort();
  const cursors = used.map(a => ({ i: 0, j: 0, price: null, fx: a.fx ? null : 1, prev: null }));
  const days = [];
  for (const date of dates) {
    let available = 0, sum = 0;
    const parts = used.map((a, k) => {
      const c = cursors[k];
      while (c.i < a.points.length && a.points[c.i].date <= date) c.price = a.points[c.i++].price;
      if (a.fx) while (c.j < a.fx.length && a.fx[c.j].date <= date) c.fx = a.fx[c.j++].price;
      const now = c.price != null && c.fx != null ? c.price * c.fx : null;
      const r = now != null && c.prev != null ? now / c.prev - 1 : null;
      if (now != null) c.prev = now;
      if (r != null) { available += a.value; sum += a.value * r; }
      return r;
    });
    if (available >= covered * MIN_AVAILABLE) days.push({ date, r: (sum / available) * (covered / total), parts });
  }
  return { days, used, covered };
}

// Kwantyl z interpolacją; xs rosnąco.
export function quantile(xs, q) {
  const pos = (xs.length - 1) * q, lo = Math.floor(pos), hi = Math.ceil(pos);
  return xs[lo] + (xs[hi] - xs[lo]) * (pos - lo);
}

// Straty jako liczby dodatnie (ułamek portfela).
export function tailRisk(days) {
  if (days.length < MIN_DAYS) return null;
  const sorted = days.map(d => d.r).sort((a, b) => a - b);
  const loss = v => Math.max(0, -v);
  const tail = sorted.slice(0, Math.max(1, Math.floor(sorted.length * 0.05)));
  const worst = days.reduce((w, d) => (d.r < w.r ? d : w));
  let month = null;
  if (days.length >= MIN_DAYS_MONTH) {
    const rolling = [];
    let acc = 0;
    const logs = days.map(d => Math.log1p(Math.max(d.r, -0.99)));
    for (let i = 0; i < logs.length; i++) {
      acc += logs[i];
      if (i >= MONTH) acc -= logs[i - MONTH];
      if (i >= MONTH - 1) rolling.push(Math.expm1(acc));
    }
    month = loss(quantile(rolling.sort((a, b) => a - b), 0.05));
  }
  return {
    n: days.length, from: days[0].date,
    var95: loss(quantile(sorted, 0.05)),
    var99: loss(quantile(sorted, 0.01)),
    es95: loss(tail.reduce((s, x) => s + x, 0) / tail.length),
    month95: month,
    worst: { date: worst.date, loss: loss(worst.r) },
  };
}

// Udział każdej pozycji w zmienności portfela (ostatni rok): w · cov(i, p) / var(p).
export function riskShares({ days, used, covered }) {
  const last = days.slice(-252);
  if (last.length < MIN_DAYS) return [];
  const mean = xs => xs.reduce((s, x) => s + x, 0) / xs.length;
  const mp = mean(last.map(d => d.r));
  const cov = used.map((a, k) => {
    const mi = mean(last.map(d => d.parts[k] ?? 0));
    return a.value * last.reduce((s, d) => s + ((d.parts[k] ?? 0) - mi) * (d.r - mp), 0);
  });
  const sum = cov.reduce((s, x) => s + x, 0);
  if (!(sum > 0)) return [];
  return used
    .map((a, k) => ({ symbol: a.symbol, weight: a.value / covered, risk: cov[k] / sum }))
    .sort((x, y) => y.risk - x.risk);
}

// Dawne spadki: tygodnie od szczytu do dołka S&P 500.
export const EPISODES = [
  { id: 'gfc',     from: '2007-10-12', to: '2009-03-06' },
  { id: 'covid',   from: '2020-02-21', to: '2020-03-20' },
  { id: 'bear22',  from: '2021-12-31', to: '2022-10-14' },
  { id: 'tariffs', from: '2025-02-14', to: '2025-04-04' },
];

// Ostatnia cena z tygodnia; null, gdy pierwsze notowanie jest późniejsze.
const priceAt = (points, date) => {
  let found = null;
  for (const p of points ?? []) { if (p.date > date) break; found = p.price; }
  return found;
};
export function changeBetween(points, from, to) {
  const a = priceAt(points, from), b = priceAt(points, to);
  return a > 0 && b > 0 ? b / a - 1 : null;
}

// Ile straciłby dzisiejszy portfel w danym okresie. Papier bez notowań z tego
// czasu zastępuje indeks jego rynku (`proxy`), walutę — brak zmiany.
export function stressEpisode(assets, { from, to }) {
  let result = 0, proxied = 0, value = 0;
  const parts = [];
  for (const a of assets) {
    value += a.value;
    let r = changeBetween(a.points, from, to);
    const isProxy = r == null;
    if (isProxy) r = changeBetween(a.proxy, from, to);
    if (r == null) return null;
    const fx = a.fx ? changeBetween(a.fx, from, to) ?? 0 : 0;
    const change = (1 + r) * (1 + fx) - 1;
    result += a.value * change;
    if (isProxy) proxied += a.value;
    parts.push({ symbol: a.symbol, change, pln: a.value * change, proxy: isProxy });
  }
  return { pln: result, proxiedShare: value > 0 ? proxied / value : 0, parts: parts.sort((x, y) => x.pln - y.pln) };
}

// Własny scenariusz (ułamki): zmiana akcji z GPW, akcji zagranicznych i walut
// innych niż waluta portfela. positions: [{ value, pl, fx }] — pl: GPW, fx: obca waluta.
export function customShock(positions, foreignCash, { dPl, dForeign, dFx }) {
  return positions.reduce((s, p) => s + p.value * ((1 + (p.pl ? dPl : dForeign)) * (1 + (p.fx ? dFx : 0)) - 1), foreignCash * dFx);
}

// Kurs krzyżowy a / b (oba do złotego; null = złoty): [{ date, price }].
export function ratioSeries(a, b) {
  if (!b) return a;
  const dates = [...new Set([...(a ?? []), ...b].map(p => p.date))].sort();
  let i = 0, j = 0, pa = a ? null : 1, pb = null;
  const out = [];
  for (const date of dates) {
    while (a && i < a.length && a[i].date <= date) pa = a[i++].price;
    while (j < b.length && b[j].date <= date) pb = b[j++].price;
    if (pa > 0 && pb > 0) out.push({ date, price: pa / pb });
  }
  return out;
}
