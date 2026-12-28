import { describe, it, expect } from 'vitest';
import { compareWithBenchmark, benchInPLN, priceAt, profitInIndex, profitSince } from './benchmarkCompare.js';

const series = [
  { date: '2024-03-01', index: 1.0 },
  { date: '2024-12-31', index: 1.2 },
  { date: '2025-06-30', index: 1.08 },
  { date: '2025-12-31', index: 1.32 },
  { date: '2026-09-25', index: 1.452 },
];
const bench = [
  { date: '2024-02-29', price: 100 },   // przed pierwszym punktem — cena „z dnia ≤"
  { date: '2024-12-30', price: 110 },
  { date: '2025-06-30', price: 121 },
  { date: '2025-12-31', price: 99 },
  { date: '2026-09-24', price: 108.9 },
];

describe('compareWithBenchmark', () => {
  it('łącznie, rok po roku i różnica w pkt proc.', () => {
    const r = compareWithBenchmark(series, bench);
    expect(r.you).toBeCloseTo(45.2, 9);
    expect(r.bench).toBeCloseTo(8.9, 9);
    expect(r.diff).toBeCloseTo(36.3, 9);
    expect(r.years.map(y => [y.year, +y.you.toFixed(4), +y.bench.toFixed(4), y.partial])).toEqual([
      [2026, 10, 10, true],
      [2025, 10, -10, false],
      [2024, 20, 10, true],
    ]);
    expect(r.years[1].diff).toBeCloseTo(20, 9);
    expect(r.youCagr).toBeGreaterThan(r.benchCagr);
    expect(r.chart[0]).toEqual({ date: '2024-03-01', you: 0, bench: 0 });
  });

  it('za mało wspólnych punktów → null', () => {
    expect(compareWithBenchmark(series, [{ date: '2026-09-24', price: 1 }])).toBeNull();
  });
});

describe('benchInPLN', () => {
  it('mnoży przez kurs z dnia ≤ daty; przed pierwszym kursem — najstarszy znany', () => {
    const out = benchInPLN([{ date: '2024-01-01', price: 10 }, { date: '2024-06-01', price: 10 }],
      [{ date: '2024-03-01', rate: 4 }, { date: '2024-05-01', rate: 3.5 }]);
    expect(out.map(p => p.price)).toEqual([40, 35]);
    expect(priceAt([], '2024-01-01')).toBeNull();
  });
});

describe('te same wpłaty w indeksie', () => {
  const row = (date, total, capital) => ({ date, total, capital });
  const index = [100, 200, 100, 110].map((price, i) => ({ date: `2026-01-0${i + 1}`, price }));
  it('wpłata kupuje, wypłata sprzedaje po kursie z dnia', () => {
    const rows = [row('2026-01-01', 1000, 1000), row('2026-01-02', 500, 1000), row('2026-01-03', 10400, 11000), row('2026-01-04', 5400, 6000)];
    expect(profitSince(rows)).toEqual([0, -500, -600, -600]);
    // 10 szt. → 2000; 10 + 100 szt. po 100 → 11 000; po 110 → 12 100, wypłata 5000 → 7100
    expect(profitInIndex(rows, index).map(v => +v.toFixed(6))).toEqual([0, 1000, 0, 1100]);
  });
  it('wypłata większa niż stan w indeksie: zostaje zero, a nie dług', () => {
    const rows = [row('2026-01-01', 1000, 1000), row('2026-01-02', 5000, 1000), row('2026-01-03', 2000, -2000), row('2026-01-04', 2000, -2000)];
    expect(profitInIndex(rows, index).map(v => +v.toFixed(6))).toEqual([0, 1000, 0, 0]);
  });
  it('indeks bez kursu z początku okresu i dzień bez znanego kapitału', () => {
    expect(profitInIndex([row('2025-01-01', 1, 1)], index)).toBeNull();
    expect(profitSince([row('2026-01-01', 100, null), row('2026-01-02', 120, 90)])).toEqual([0, 20]);
  });
});
