import { describe, it, expect } from 'vitest';
import { forecastDividends, withRecordedDividends } from './dividendForecast.js';

const today = '2026-09-28';
const positions = [
  { symbol: 'PKO.WA', qty: 100, currency: 'PLN' },
  { symbol: 'AAPL', qty: 10, currency: 'USD' },
];
const history = {
  // PKO: roczna w lipcu; starsza (sprzed roku) nie wchodzi.
  'PKO.WA': [{ date: '2025-07-01', amount: 9.99 }, { date: '2026-07-10', amount: 5.55 }],
  // AAPL: kwartalnie.
  AAPL: [
    { date: '2025-11-10', amount: 0.26 }, { date: '2026-02-09', amount: 0.26 },
    { date: '2026-05-11', amount: 0.26 }, { date: '2026-08-11', amount: 0.26 },
  ],
};
const taxRate = (sym, cur) => (cur === 'PLN' ? 0.19 : 0.19);

describe('forecastDividends', () => {
  it('przesuwa wypłaty z ostatnich 12 mies. o rok i liczy netto', () => {
    const r = forecastDividends({ positions, history, fx: { USD: 4 }, taxRate, today });
    expect(r.months).toHaveLength(13);
    expect(r.months[0].ym).toBe('2026-09');
    expect(r.months[11].ym).toBe('2027-08');
    const pko = r.months.find(m => m.ym === '2027-07');
    expect(pko.items[0]).toMatchObject({ symbol: 'PKO.WA', perShare: 5.55, announced: false });
    expect(pko.gross).toBeCloseTo(555, 9);
    // AAPL: 4 wypłaty × 10 akcji × 0,26 $ × 4 zł = 41,6 zł
    const aapl = r.symbols.find(s => s.symbol === 'AAPL');
    expect(aapl.count).toBe(4);
    expect(aapl.gross).toBeCloseTo(41.6, 9);
    expect(r.gross).toBeCloseTo(596.6, 9);
    expect(r.net).toBeCloseTo(596.6 * 0.81, 9);
    expect(r.next).toMatchObject({ symbol: 'AAPL', date: '2026-11-10' });
  });

  it('22 grudnia: wypłata z początku grudnia za rok jest w prognozie (12 miesięcy od dziś)', () => {
    const r = forecastDividends({
      positions: [{ symbol: 'MU', qty: 100, currency: 'PLN' }, { symbol: 'NVDA', qty: 100, currency: 'PLN' }], today: '2026-12-22',
      history: { MU: [{ date: '2025-12-30', amount: 1 }], NVDA: [{ date: '2026-06-04', amount: 2 }, { date: '2026-12-04', amount: 3 }] },
    });
    expect(r.months.filter(m => m.gross).map(m => [m.ym, m.gross])).toEqual([['2026-12', 100], ['2027-06', 200], ['2027-12', 300]]);
    expect(r.next).toMatchObject({ date: '2026-12-30', isPayDate: false });
    const paid = forecastDividends({ positions: [{ symbol: 'CDR.WA', qty: 1, currency: 'PLN' }], today: '2026-12-22', announced: [{ symbol: 'CDR.WA', date: '2026-12-21', payDate: '2026-12-29', amount: 1.2 }] });
    expect(paid.next).toMatchObject({ date: '2026-12-29', isPayDate: true });
  });

  it('ogłoszona dywidenda zastępuje przewidywaną (kwota i data wypłaty)', () => {
    const r = forecastDividends({
      positions, history, fx: { USD: 4 }, taxRate, today,
      announced: [{ symbol: 'PKO.WA', date: '2027-06-20', payDate: '2027-07-05', amount: 6.1 }],
    });
    const items = r.months.flatMap(m => m.items).filter(i => i.symbol === 'PKO.WA');
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ date: '2027-07-05', perShare: 6.1, announced: true });
  });

  it('bez kursu waluty pozycja jest pomijana, a nie liczona po 1', () => {
    const r = forecastDividends({ positions, history, fx: {}, taxRate, today });
    expect(r.symbols.map(s => s.symbol)).toEqual(['PKO.WA']);
  });
});

describe('withRecordedDividends', () => {
  const isDiv = t => t.type === 'DIV';
  const today = '2026-11-09';
  const positions = [{ symbol: 'PKO.WA', qty: 100, currency: 'PLN' }, { symbol: 'AAPL', qty: 5, currency: 'USD' }];

  it('bez historii z Yahoo — wypłaty z transakcji, na akcję', () => {
    const tx = [
      { type: 'DIV', symbol: 'PKO.WA', qty: 100, price: 5.47, currency: 'PLN', date: '2026-07-12' },
      { type: 'DIV', symbol: 'PKO.WA', qty: null, price: 300, currency: 'PLN', date: '2025-12-01' },
      { type: 'DIV', symbol: 'PKO.WA', qty: 100, price: 4, currency: 'PLN', date: '2025-06-01' },   // ponad rok temu
    ];
    const h = withRecordedDividends({}, tx, positions, { today, isDiv, sharesAt: () => 60 });
    expect(h['PKO.WA']).toEqual([{ date: '2026-07-12', amount: 5.47 }, { date: '2025-12-01', amount: 5 }]);
    const f = forecastDividends({ positions, history: h, today });
    expect(f.gross).toBeCloseTo(100 * 5.47 + 100 * 5, 6);
  });

  it('historia z Yahoo ma pierwszeństwo; dywidenda w innej walucie pominięta', () => {
    const yahoo = { AAPL: [{ date: '2026-08-10', amount: 0.26 }] };
    const tx = [
      { type: 'DIV', symbol: 'AAPL', qty: 5, price: 0.26, currency: 'USD', date: '2026-08-14' },
      { type: 'DIV', symbol: 'PKO.WA', qty: null, price: 30, currency: 'USD', date: '2026-07-12' },
    ];
    const h = withRecordedDividends(yahoo, tx, positions, { today, isDiv, sharesAt: () => 100 });
    expect(h.AAPL).toEqual(yahoo.AAPL);
    expect(h['PKO.WA']).toBeUndefined();
  });
});
