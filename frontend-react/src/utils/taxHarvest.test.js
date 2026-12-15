import { describe, it, expect } from 'vitest';
import { lastSellDate } from './taxHarvest.js';

describe('lastSellDate', () => {
  it('GPW T+2 bez rozliczeń 31.12 — 2025 zgodnie z komunikatem mBanku (23.12)', () => {
    expect(lastSellDate('PKO.WA', 'PLN', 2025)).toBe('2025-12-23');
  });

  it('2026: GPW 28.12, USA (T+1) 30.12, wg daty zawarcia — ostatnia sesja', () => {
    expect(lastSellDate('PKO.WA', 'PLN', 2026)).toBe('2026-12-28');
    expect(lastSellDate('AAPL', 'USD', 2026)).toBe('2026-12-30');
    expect(lastSellDate('PKO.WA', 'PLN', 2026, 'trade')).toBe('2026-12-30');
  });
});
