// Ten sam portfel prowadzony w kilku walutach i NIEZALEŻNY kalkulator oczekiwanych
// kwot (celowo bez importów z src/). Kursy z przeszłości mocno odbiegają od
// dzisiejszych, więc każde przeliczenie po złym kursie od razu widać.
import { day, PRICES } from './fixtures.js';

export const NOW_FX = { PLN: 1, USD: 3.6, EUR: 3.6 / 0.86, GBP: 3.6 / 0.76, CHF: 3.6 / 0.8 };
const DRIFT = { PLN: 0, USD: 0.3, EUR: 0.08, GBP: -0.12, CHF: -0.25 };     // o ile inny był kurs rok temu
const ago = d => Math.round((Date.parse(day(0)) - Date.parse(d)) / 864e5);
export const fxOn = (c, d) => +(NOW_FX[c] * (1 + DRIFT[c] * ago(d) / 365)).toFixed(4);
const rate = (c, d) => (d ? (c === 'PLN' ? 1 : fxOn(c, d)) : NOW_FX[c]);

Object.assign(PRICES, { 'ASML.AS': [600, 'EUR'], 'SHEL.L': [2900, 'GBp'], 'NESN.SW': [90, 'CHF'] });
const PRICE = { AAPL: [200, 'USD'], 'PKO.WA': [62, 'PLN'], 'ASML.AS': [600, 'EUR'], 'SHEL.L': [29, 'GBP'], 'NESN.SW': [90, 'CHF'], BTC: [90000, 'USD'] };

const T = (type, symbol, qty, price, currency, days, x = {}) => ({ id: `a${type}${symbol}${days}`, type, symbol, qty, price, currency, date: day(-days), ...x });
export const TX = [
  T('BUY', 'AAPL', 10, 150, 'USD', 300, { fee: 5 }), T('BUY', 'AAPL', 5, 180, 'USD', 200), T('SELL', 'AAPL', 6, 190, 'USD', 100, { fee: 3 }),
  T('DIV', 'AAPL', 15, 0.25, 'USD', 150, { tax: 0.56 }),
  T('BUY', 'PKO.WA', 100, 50, 'PLN', 250), T('DIV', 'PKO.WA', 100, 5, 'PLN', 90, { tax: 95 }),
  T('BUY', 'ASML.AS', 3, 500, 'EUR', 180), T('BUY', 'SHEL.L', 20, 26, 'GBP', 120), T('BUY', 'NESN.SW', 10, 95, 'CHF', 60),
  T('BUY', 'BTC', 0.05, 60000, 'USD', 220),
  T('BUY', 'MSFT', 2, 400, 'USD', 280), T('SELL', 'MSFT', 2, 350, 'USD', 70),
];
export const CASH = { PLN: 1000, USD: 250, EUR: 100 };

/** Oczekiwane kwoty w walucie B: każdy przepływ po kursie ze swojego dnia. */
export function oracle(B) {
  const at = (v, c, d) => v * rate(c, d) / rate(B, d);
  const lots = {}, out = { pos: {}, realized: [], div: 0, divGross: 0, divAfterTax: 0, native: {}, divIn: {}, realizedIn: {} };
  const nat = (c, v) => { out.native[c] = (out.native[c] ?? 0) + v; };
  for (const t of [...TX].sort((a, b) => a.date.localeCompare(b.date))) {
    const l = (lots[t.symbol] ??= { qty: 0, own: 0, cost: 0, c: t.currency });
    if (t.type === 'BUY') { const v = t.qty * t.price + (t.fee ?? 0); l.qty += t.qty; l.own += v; l.cost += at(v, t.currency, t.date); }
    if (t.type === 'SELL') {
      const part = t.qty / l.qty, got = t.qty * t.price - (t.fee ?? 0);
      const pl = at(got, t.currency, t.date) - l.cost * part, y = t.date.slice(0, 4);
      out.realized.push({ symbol: t.symbol, pl }); out.realizedIn[y] = (out.realizedIn[y] ?? 0) + pl;
      nat(t.currency, -(got - l.own * part));
      l.qty -= t.qty; l.own *= 1 - part; l.cost *= 1 - part;
    }
    // div — wpłynęło na rachunek (wchodzi w zysk); divAfterTax — „netto”: za granicą z dopłatą do 19% w Polsce.
    if (t.type === 'DIV') { out.divAfterTax += at(t.qty * t.price - (t.symbol.endsWith('.WA') ? t.tax : Math.max(t.tax, 0.19 * t.qty * t.price)), t.currency, t.date); out.divGross += at(t.qty * t.price, t.currency, t.date); const got = at(t.qty * t.price - t.tax, t.currency, t.date), y = t.date.slice(0, 4); out.div += got; out.divIn[y] = (out.divIn[y] ?? 0) + got; nat(t.currency, -(t.qty * t.price - t.tax)); }
  }
  for (const [s, l] of Object.entries(lots)) if (l.qty > 1e-9) {
    const value = at(l.qty * PRICE[s][0], PRICE[s][1]);
    out.pos[s] = { qty: l.qty, avg: l.own / l.qty, currency: l.c, cost: l.cost, value, pl: value - l.cost };
    nat(l.c, l.own);
  }
  for (const [c, v] of Object.entries(CASH)) nat(c, v);
  const sum = k => Object.values(out.pos).reduce((s, p) => s + p[k], 0);
  out.cash = Object.entries(CASH).reduce((s, [c, v]) => s + at(v, c), 0);
  out.stocks = sum('value'); out.cost = sum('cost'); out.unreal = sum('pl'); out.total = out.stocks + out.cash;
  out.gain = out.realized.filter(r => r.pl > 0).reduce((s, r) => s + r.pl, 0);
  out.loss = out.realized.filter(r => r.pl < 0).reduce((s, r) => s + r.pl, 0);
  out.realizedSum = out.gain + out.loss;
  // Zapisy wartości z 40 dni: od pierwszego dnia bez wpłat, wartość rośnie do dzisiejszej.
  out.first = day(-40);
  out.paidIn = Object.entries(out.native).reduce((s, [c, v]) => s + at(v, c, out.first), 0);
  return out;
}

export function snapshots() {
  const o = oracle('PLN'), days = Array.from({ length: 40 }, (_, i) => day(i - 40));
  const of = f => Object.fromEntries(days.map((d, i) => [d, f(d, i)]));
  const worth = (d, k = 0.9) => k * Object.entries(o.pos).reduce((s, [sym, p]) => s + p.qty * PRICE[sym][0] * rate(PRICE[sym][1], d), 0) + Object.entries(CASH).reduce((s, [c, v]) => s + v * rate(c, d), 0);
  return {
    data: {
      snapshots: of((d, i) => worth(d, 0.9 + i * 0.002)),
      snapshotsInvested: of(d => Object.values(o.pos).reduce((s, p) => s + p.qty * p.avg * rate(p.currency, d), 0)),
      snapshotsFx: of(d => Object.fromEntries(Object.keys(NOW_FX).map(c => [c, rate(c, d)]))),
      snapshotsCapital: of(() => o.paidIn), snapshotsCapitalNative: of(() => o.native),
    },
  };
}

export async function seedAudit(context, currency) {
  await context.route(/\/api\/fx-rate\?/, route => {
    const q = new URL(route.request().url()).searchParams, c = q.get('currency');
    return route.fulfill({ json: { rates: Object.fromEntries((q.get('dates') || '').split(',').map(d => [d, fxOn(c, d)])) } });
  });
  const o = oracle(currency), snaps = snapshots();
  o.startValue = snaps.data.snapshots[o.first] / rate(currency, o.first);
  const p = await (await context.request.post('/api/portfolios', { data: { name: `Audyt ${currency}`, currency, account_type: '' } })).json();
  const holdings = Object.entries(o.pos).map(([symbol, x]) => ({ symbol, qty: x.qty, avgPrice: x.avg, currency: x.currency, ...(symbol === 'BTC' ? { assetType: 'crypto' } : {}) }));
  const r = await context.request.post(`/api/portfolios/${p.id}/data`, { data: { portfolio: { holdings }, cash: CASH, transactions: TX, ...snaps.data } });
  if (!r.ok()) throw new Error(await r.text());
  return { p, o };
}
