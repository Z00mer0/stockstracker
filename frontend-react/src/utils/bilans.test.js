// Losowe portfele: to samo konto liczone dwiema drogami musi dać ten sam wynik.
//   wartość − wpłaty netto = zrealizowany + papierowy + dywidendy netto + odsetki i opłaty
// Łapie błędy, których nie widać w pojedynczych przykładach (prowizje, ułamki, podziały akcji, kolejność w dniu).
import { describe, expect, it } from 'vitest';
import { planImport } from './importApply.js';
import { computeRealizedTrades } from './realizedPL.js';
import { cashResult, divNet, normalizeType } from './transactions.js';
import { simulate } from './rebuildHistory.js';
import { toCsv, transactionHeaders, transactionRows } from './exporters.js';
import { parseTransactionsCsv } from './transactionsCsv.js';
import pl from '../translations/pl.js';

const random = seed => () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
const SYMBOLS = ['PKO.WA', 'CDR.WA', 'XTB.WA', 'ETFBW20TR.WA'];

function history(seed) {
  const r = random(seed), pick = a => a[Math.floor(r() * a.length)], money = (a, b) => Math.round((a + r() * (b - a)) * 100) / 100;
  const held = {}, price = Object.fromEntries(SYMBOLS.map(s => [s, money(20, 200)]));
  const out = [{ type: 'CASH', symbol: '', qty: null, price: 100000, currency: 'PLN' }];
  for (let i = 0; i < 120; i++) {
    const s = pick(SYMBOLS), k = r();
    price[s] = Math.max(1, Math.round(price[s] * (0.9 + r() * 0.22) * 100) / 100);
    if (k < 0.4 || !(held[s] > 0)) {
      const qty = r() < 0.3 ? Math.round(r() * 1e4) / 1e4 + 0.0001 : 1 + Math.floor(r() * 20);
      held[s] = (held[s] ?? 0) + qty;
      out.push({ type: 'BUY', symbol: s, qty, price: price[s], currency: 'PLN', ...(r() < 0.6 ? { fee: money(1, 12) } : {}) });
    } else if (k < 0.7) {
      const qty = r() < 0.35 ? held[s] : Math.round(held[s] * r() * 1e4) / 1e4;
      if (!(qty > 0)) continue;
      held[s] = Math.max(0, +(held[s] - qty).toFixed(8));
      out.push({ type: 'SELL', symbol: s, qty, price: price[s], currency: 'PLN', ...(r() < 0.6 ? { fee: money(1, 12) } : {}) });
    } else if (k < 0.8) out.push({ type: 'DIV', symbol: s, qty: null, price: money(5, 90), currency: 'PLN', tax: money(0, 5) });
    else if (k < 0.86) { const ratio = pick([2, 4, 10]); held[s] *= ratio; price[s] = Math.round(price[s] / ratio * 100) / 100 || 0.01; out.push({ type: 'SPLIT', symbol: s, qty: null, price: null, ratio, currency: 'PLN' }); }
    else if (k < 0.93) out.push({ type: 'CASH', symbol: '', qty: null, price: money(-3000, 6000), currency: 'PLN' });
    else out.push({ type: 'CASH', symbol: '', qty: null, price: money(-9, 25), currency: 'PLN', kind: pick(['interest', 'fee', 'tax']) });
  }
  // Po dwie transakcje dziennie; podział akcji ma osobny dzień (obowiązuje od otwarcia sesji).
  let day = Date.UTC(2024, 0, 2), n = 0;
  const txs = out.map((t, i) => {
    if (n >= 2 || (n && (t.type === 'SPLIT' || out[i - 1].type === 'SPLIT'))) { day += 864e5; n = 0; }
    n++;
    return { id: `t${i}`, note: '', ...t, date: new Date(day).toISOString().slice(0, 10) };
  });
  return { price, held, txs };
}

const sides = ({ txs, price }) => {
  const { holdings, cash, transactions: saved } = planImport({}, { incoming: txs, rate: () => 1 });
  const sum = (a, f) => a.reduce((s, x) => s + f(x), 0), is = k => txs.filter(t => normalizeType(t.type) === k);
  const paper = sum(holdings, h => h.qty * (price[h.symbol] - h.avgPrice));
  const value = (cash.PLN ?? 0) + sum(holdings, h => h.qty * price[h.symbol]);
  const deposits = sum(is('CASH').filter(t => !t.kind), t => t.price);
  return { holdings, cash, value, profit: value - deposits, parts: sum(computeRealizedTrades(saved, { PLN: 1 }), t => t.plPLN) + paper + sum(is('DIV'), divNet) + sum(is('CASH'), cashResult) };
};

describe('bilans losowych portfeli', () => {
  const seeds = Array.from({ length: 60 }, (_, i) => i * 7919 + 1);

  it('zysk z wartości konta = suma źródeł zysku', () => {
    for (const seed of seeds) {
      const h = history(seed), { profit, parts } = sides(h);
      expect(Math.abs(profit - parts), `ziarno ${seed}: ${profit} i ${parts}`).toBeLessThan(0.05);
    }
  });

  it('ilości w portfelu zgadzają się z historią', () => {
    for (const seed of seeds) {
      const h = history(seed), { holdings } = sides(h);
      for (const s of SYMBOLS) expect(holdings.find(x => x.symbol === s)?.qty ?? 0, `ziarno ${seed} ${s}`).toBeCloseTo(h.held[s] ?? 0, 4);
    }
  });

  it('wykres historii kończy na tej samej wartości i tych samych wpłatach', () => {
    for (const seed of seeds) {
      const h = history(seed), { profit, value } = sides(h), last = h.txs.at(-1).date;
      const end = simulate(h.txs, [...new Set(h.txs.map(t => t.date))], { price: s => h.price[s], rate: () => 1 })[last];
      expect(end.total, `ziarno ${seed}`).toBeCloseTo(value, 1);
      expect(end.total - end.capital, `ziarno ${seed}`).toBeCloseTo(profit, 1);
    }
  });

  it('eksport do pliku i import dają ten sam portfel', () => {
    for (const seed of seeds.slice(0, 20)) {
      const h = history(seed), { valid } = parseTransactionsCsv(toCsv(transactionHeaders(k => pl[k]), transactionRows(h.txs)), () => Math.random().toString(36));
      const a = sides(h), b = sides({ ...h, txs: valid });
      expect(b.profit, `ziarno ${seed}`).toBeCloseTo(a.profit, 4);
      expect(b.cash.PLN).toBeCloseTo(a.cash.PLN, 4);
    }
  });
});
