import { describe, it, expect } from 'vitest';
import { comparePrice } from './priceCheck.js';

const t = iso => Math.floor(Date.parse(iso) / 1000);

describe('comparePrice', () => {
  const check = { source: 'BiznesRadar', price: 63.5, date: '2026-11-09', time: '17:05' };
  it('rozjazd ponad 1% z tej samej sesji', () => {
    const r = comparePrice(62.4, t('2026-11-09T16:05:00Z'), check);
    expect(r.diffPct).toBeCloseTo(1.763, 2);
    expect(r.mismatch).toBe(true);
  });
  it('zgodne kursy albo kurs z innego dnia — bez ostrzeżenia', () => {
    expect(comparePrice(63.3, t('2026-11-09T16:05:00Z'), check).mismatch).toBe(false);
    expect(comparePrice(60, t('2026-11-08T16:05:00Z'), check).mismatch).toBe(false);
  });
  it('brak drugiego źródła', () => {
    expect(comparePrice(62.4, null, null)).toBeNull();
  });
});
