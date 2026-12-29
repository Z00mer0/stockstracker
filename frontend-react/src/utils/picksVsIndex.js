// „Twoje spółki a indeks": co by było, gdyby za każdy zakup kupić w tym samym
// dniu i za tę samą kwotę indeks, a przy sprzedaży sprzedać taką samą jego część.
// Różnica pokazuje, ile dał wybór spółek, a nie samo bycie na giełdzie.
// Spółki z GPW porównujemy z WIG, resztę z S&P 500 (oba z dywidendami).
import { baseSymbol } from './ledger.js';
import { cashflowPLN, rateOn } from './fxHistory.js';
import { priceAt } from './benchmarkCompare.js';
import { splitAdjusted } from './splits.js';
import { isCfd, normalizeType } from './transactions.js';

const ORDER = { BUY: 0, DIV: 1, SELL: 2 };

// positions: wycenione pozycje (qty, valuePLN); indexes: { WIG, SPX } — [{ date, price }] rosnąco,
// WIG w złotych, SPX w dolarach. Kwoty w PLN.
// → { rows: [{ symbol, index, paid, actual, alt, diff, actualPct, altPct, open }], skipped: [symbol] }
// Pomijamy spółki, których historia nie zgadza się z pozycją albo sięga dalej niż indeks.
export function picksVsIndex({ positions = [], transactions = [], hist = null, fxRates = {}, indexes }) {
  const usd = fxRates.USD ?? 1;
  const indexPLN = (key, tx) => {
    const price = priceAt(indexes[key], tx.date);
    if (price == null) return price;
    if (key === 'WIG') return price * (rateOn(hist, 'PLN', tx.date) ?? 1);
    // Bez kursu dolara z tego dnia (np. zakup w euro): relacja walut z dziś.
    const rate = rateOn(hist, 'USD', tx.date) ?? (rateOn(hist, tx.currency, tx.date) ?? fxRates[tx.currency] ?? 1) * usd / (fxRates[tx.currency] || 1);
    return price * rate;
  };

  const held = new Map(positions.map(p => [baseSymbol(p.symbol), p]));
  const groups = new Map();
  for (const tx of splitAdjusted(transactions)) {
    if (!tx.symbol || !tx.date || isCfd(tx) || !(normalizeType(tx.type) in ORDER)) continue;
    const k = baseSymbol(tx.symbol);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(tx);
  }

  const rows = [], skipped = [];
  for (const [key, txs] of groups) {
    const pos = held.get(key);
    const symbol = pos?.symbol ?? txs[0].symbol;
    const index = /\.(WA|PL)$/i.test(symbol) ? 'WIG' : 'SPX';
    let qty = 0, units = 0, paid = 0, got = 0, altGot = 0, ok = indexes[index].length > 0;
    for (const tx of [...txs].sort((a, b) => a.date.localeCompare(b.date) || ORDER[normalizeType(a.type)] - ORDER[normalizeType(b.type)])) {
      const type = normalizeType(tx.type);
      const flow = cashflowPLN(tx, hist, fxRates);
      if (type === 'DIV') { got += flow; continue; }
      const price = indexPLN(index, tx);
      if (!(price > 0) || !(tx.qty > 0) || (type === 'SELL' && tx.qty > qty * 1.001)) { ok = false; break; }
      if (type === 'BUY') {
        qty += tx.qty; paid -= flow; units -= flow / price;
      } else {
        const part = Math.min(1, tx.qty / qty);
        altGot += units * part * price;
        units *= 1 - part; qty -= tx.qty; got += flow;
      }
    }
    const left = pos?.qty ?? 0;
    if (Math.abs(qty - left) > Math.max(left, qty) * 0.01 + 1e-6 || (left > 0 && pos.valuePLN == null)) ok = false;
    if (!ok || !(paid > 0)) { if (left > 0 || paid > 0) skipped.push(symbol); continue; }
    const last = indexes[index].at(-1).price * (index === 'WIG' ? 1 : usd);
    const actual = got + (left > 0 ? pos.valuePLN : 0) - paid;
    const alt = altGot + units * last - paid;
    rows.push({ symbol, index, paid, actual, alt, diff: actual - alt, actualPct: actual / paid * 100, altPct: alt / paid * 100, open: left > 0 });
  }
  skipped.push(...[...held].filter(([key, p]) => p.qty > 0 && !groups.has(key)).map(([, p]) => p.symbol));
  return { rows: rows.sort((a, b) => b.diff - a.diff), skipped };
}
