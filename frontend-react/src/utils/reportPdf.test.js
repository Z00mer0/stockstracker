import { describe, expect, it } from 'vitest';
import { buildReportDoc, chartSvg } from './reportPdf.js';

const f = { money: (v, s) => `${s && v > 0 ? '+' : ''}${v} zł`, pct: v => (v == null ? '—' : `${v}%`), num: (v, d) => Number(v).toFixed(d), date: d => d };
const data = {
  title: 'Raport', preparedFor: 'Klient', logo: null, portfolioName: 'Główny', periodLabel: '2026', range: 'a → b', generated: '22.12.2026',
  report: { pct: 5, result: 777, startValue: 1000, endValue: 1888, flows: 111, net: true, dividends: 33, realized: 44, buys: 1, sells: 0, fees: 2 },
  bench: { wig20: 3, sp500: null }, risk: { vol: 12, mdd: 4, sharpe: 1.234 },
  history: [{ date: '2026-01-01', value: 1000, capital: 1000 }, { date: '2026-12-01', value: 1888, capital: 1111 }],
  months: [], groups: [{ title: 'col_currency', rows: [{ name: 'USD', share: 100 }] }],
  positions: [{ symbol: 'AAPL', name: 'Apple', qty: 1.5, price: 200, currency: 'USD', value: 1888, share: 100, gainPct: 9 }],
  transactions: [
    { date: '2026-02-01', type: 'Kupno', trade: true, symbol: 'AAPL', qty: 1.5, price: 190, currency: 'USD', amount: 285 },
    { date: '2026-03-01', type: 'Gotówka', trade: false, symbol: '', qty: null, price: 5432, currency: 'PLN', amount: 5432 },
  ],
};
const text = opts => JSON.stringify(buildReportDoc(data, { t: k => k, f, ...opts }).content);

describe('buildReportDoc', () => {
  it('zawiera wynik, skład, transakcje i dla kogo', () => {
    const out = text();
    for (const s of ['+777 zł', '1888 zł', 'Klient', 'AAPL', '1.5000', '5432.00 PLN', '1.23']) expect(out).toContain(s);
  });

  it('bez kwot nie zdradza żadnej wartości ani liczby akcji', () => {
    const out = text({ hideAmounts: true });
    for (const s of [' zł', '777', '1888', '1.5000', '5432', '285']) expect(out).not.toContain(s);
    expect(out).toContain('AAPL');
  });

  it('każdy wiersz tabeli ma tyle komórek, ile kolumn', () => {
    for (const hideAmounts of [false, true]) {
      const doc = buildReportDoc(data, { t: k => k, f, hideAmounts });
      const tables = [];
      JSON.stringify(doc.content, (k, v) => { if (v?.table) tables.push(v.table); return v; });
      expect(tables.length).toBeGreaterThan(4);
      for (const tb of tables) for (const row of tb.body) expect(row).toHaveLength(tb.widths.length);
    }
  });
});

describe('chartSvg', () => {
  it('stała wartość i brak kapitału nie psują ścieżki', () => {
    const svg = chartSvg([{ value: 5, capital: null }, { value: 5, capital: null }]);
    expect(svg).not.toContain('NaN');
    expect(svg).not.toContain('stroke-dasharray');
  });
});
