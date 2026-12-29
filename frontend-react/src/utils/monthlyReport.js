// Raport miesięczny portfela z zapisanych dziennych wartości (snapshotów)
// i transakcji. Wynik bez wpłat i wypłat: zmiana wartości minus zmiana
// kapitału własnego (snapshot.capital), procent jak w Historii.
import { periodPct } from './historyStats.js';
import { rateOfTx } from './fxHistory.js';
import { computeRealizedTrades } from './realizedPL.js';
import { isCfd, normalizeType, divNet, txFee } from './transactions.js';

export function monthBounds(month) {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const prev = new Date(Date.UTC(y, m - 1, 0)).toISOString().slice(0, 10);
  return { start: `${month}-01`, end: `${month}-${String(last).padStart(2, '0')}`, prevEnd: prev };
}

export function shiftMonth(month, n) {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
}

// Okres raportu: 'RRRR-MM' (miesiąc), 'RRRR-Qn' (kwartał) albo 'RRRR' (rok).
export const isPeriod = p => /^\d{4}(-(0[1-9]|1[0-2]|Q[1-4]))?$/.test(p || '');
export const periodKind = p => (/^\d{4}$/.test(p) ? 'year' : /-Q[1-4]$/.test(p) ? 'quarter' : 'month');

// Okres danego rodzaju, w którym leży miesiąc.
export function periodOf(month, kind) {
  const y = month.slice(0, 4);
  if (kind === 'year') return y;
  if (kind === 'quarter') return `${y}-Q${Math.ceil(Number(month.slice(5, 7)) / 3)}`;
  return month;
}

// Pierwszy i ostatni miesiąc okresu.
export function periodMonths(p) {
  const y = p.slice(0, 4);
  const kind = periodKind(p);
  if (kind === 'year') return [`${y}-01`, `${y}-12`];
  if (kind === 'quarter') {
    const q = Number(p.slice(6));
    return [`${y}-${String(q * 3 - 2).padStart(2, '0')}`, `${y}-${String(q * 3).padStart(2, '0')}`];
  }
  return [p, p];
}

export function periodBounds(p) {
  const [first, last] = periodMonths(p);
  const a = monthBounds(first);
  return { start: a.start, end: monthBounds(last).end, prevEnd: a.prevEnd };
}

export function shiftPeriod(p, n) {
  const kind = periodKind(p);
  if (kind === 'year') return String(Number(p) + n);
  if (kind === 'quarter') return periodOf(shiftMonth(periodMonths(p)[0], 3 * n), 'quarter');
  return shiftMonth(p, n);
}

// snapshots: [{ date, total, capital, fixed? }] (PLN); fixed — aktywa bez znanej
// historii: w wartości tak, w podstawie procentu nie (utils/outsideAssets.js). month: dowolny okres (miesiąc,
// kwartał, rok — zob. periodBounds). → raport albo null bez danych.
export function monthlyReport({ snapshots = [], transactions = [], fxRates = {}, hist = null, month }) {
  const { start, end } = periodBounds(month);
  const asc = [...snapshots].filter(s => s.total > 0).sort((a, b) => a.date.localeCompare(b.date));
  const endSnap = [...asc].reverse().find(s => s.date <= end && s.date >= start);
  if (!endSnap) return null;
  // Start: ostatni dzień przed okresem; nowy portfel — pierwszy dzień w okresie.
  const before = [...asc].reverse().find(s => s.date < start);
  const startSnap = before ?? asc.find(s => s.date >= start);
  const partial = !before;
  const net = startSnap.capital != null && endSnap.capital != null;
  const flows = net ? endSnap.capital - startSnap.capital : 0;
  const result = endSnap.total - startSnap.total - flows;
  // Procent jak w Historii; bez aktywów, których dawnej wartości nie znamy (fixed).
  // Tu także dni z kontem na zero — wpłata po nich ma wtedy swój dzień.
  const rows = [...snapshots].sort((a, b) => a.date.localeCompare(b.date)).filter(s => s.total != null && s.date >= startSnap.date && s.date <= endSnap.date)
    .map(s => ({ date: s.date, total: s.total - (s.fixed ?? 0), capital: net && s.capital != null ? s.capital - (s.fixed ?? 0) : null }));

  const inMonth = t => t.date && t.date.slice(0, 10) >= start && t.date.slice(0, 10) <= end;
  const rate = tx => rateOfTx(tx, hist, fxRates);
  let dividends = 0, fees = 0, buys = 0, sells = 0;
  for (const t of transactions.filter(t => inMonth(t) && !isCfd(t))) {
    const type = normalizeType(t.type);
    if (type === 'DIV') dividends += divNet({ ...t, qty: t.qty || 1, price: t.price || 0 }) * rate(t);
    if (type === 'BUY') { buys++; fees += txFee(t) * rate(t); }
    if (type === 'SELL') { sells++; fees += txFee(t) * rate(t); }
  }
  const realized = computeRealizedTrades(transactions, fxRates, hist)
    .filter(tr => tr.date >= start && tr.date <= end)
    .reduce((s, tr) => s + tr.plPLN, 0);

  return {
    month, startDate: startSnap.date, endDate: endSnap.date, partial,
    startValue: startSnap.total, endValue: endSnap.total,
    net, flows, result, pct: periodPct(rows), rows,
    dividends, fees, buys, sells, realized,
  };
}

export const changePct = (from, to) => (from > 0 && to > 0 ? (to / from - 1) * 100 : null);
