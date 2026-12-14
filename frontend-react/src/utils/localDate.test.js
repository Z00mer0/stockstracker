import { describe, it, expect } from 'vitest';
import { localDate, localMonth } from './localDate.js';

describe('localDate', () => {
  it('data lokalna, nie UTC (0:30 w Polsce to nadal dziś)', () => {
    const d = new Date(2026, 11, 1, 0, 30);   // 1 grudnia 0:30 czasu lokalnego
    expect(localDate(d)).toBe('2026-12-01');
    expect(localMonth(d)).toBe('2026-12');
  });
  it('dopełnia zera', () => {
    expect(localDate(new Date(2026, 0, 5, 12))).toBe('2026-01-05');
  });
});
