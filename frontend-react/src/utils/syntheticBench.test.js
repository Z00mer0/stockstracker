import { afterEach, describe, expect, it } from 'vitest';
import { priceAt } from './benchmarkCompare.js';
import { depositSeries, monthEndSeries } from './syntheticBench.js';

describe('inflacja jako indeks', () => {
  // Wskaźnik z listopada opisuje ceny z całego miesiąca, a najnowszy jest zawsze sprzed miesiąca.
  const cpi = monthEndSeries([{ date: '2025-11-01', price: 100 }, { date: '2025-12-01', price: 100 }, { date: '2026-10-01', price: 103.3 }, { date: '2026-11-01', price: 103.1 }]);
  it('rok do 29.12 to ogłoszone r/r z listopada, a miesiąc — ostatnie m/m, nie 0%', () => {
    expect(cpi.at(-1).date).toBe('2026-11-30');
    expect(priceAt(cpi, '2026-12-29') / priceAt(cpi, '2025-12-29')).toBeCloseTo(1.031, 9);
    expect(priceAt(cpi, '2026-12-29') / priceAt(cpi, '2026-11-29')).toBeCloseTo(103.1 / 103.3, 9);
  });
});

describe('lokata 5%', () => {
  const zone = process.env.TZ;
  afterEach(() => { process.env.TZ = zone ?? ''; if (zone == null) delete process.env.TZ; });
  it('po zmianie czasu każdy dzień jest raz', () => {
    process.env.TZ = 'Europe/Warsaw';
    const pts = depositSeries('2025-12-29', '2026-12-29');
    expect(new Set(pts.map(p => p.date)).size).toBe(366);
    expect(pts.find(p => p.date === '2026-07-15').price / pts[0].price).toBeCloseTo(1.05 ** (198 / 365), 9);
    expect(pts.at(-1)).toMatchObject({ date: '2026-12-29' });
    expect(pts.at(-1).price / pts[0].price).toBeCloseTo(1.05, 9);
  });
});
