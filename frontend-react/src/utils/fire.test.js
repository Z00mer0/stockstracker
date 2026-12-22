import { describe, it, expect } from 'vitest';
import { yearsToFire } from './fire.js';

describe('yearsToFire', () => {
  it('zerowy zwrot: cel / wpłata', () => {
    expect(yearsToFire({ start: 0, monthlySav: 1000, realReturn: 0, target: 120000 })).toBeCloseTo(10, 6);
  });
  it('ujemny realny zwrot wydłuża drogę, też od samych wpłat', () => {
    expect(yearsToFire({ start: 0, monthlySav: 1000, realReturn: -0.03, target: 120000 })).toBeGreaterThan(11);
  });
  it('dodatni zwrot skraca; cel osiągnięty → 0', () => {
    expect(yearsToFire({ start: 0, monthlySav: 1000, realReturn: 0.05, target: 120000 })).toBeLessThan(8.5);
    expect(yearsToFire({ start: 200000, monthlySav: 0, realReturn: 0.05, target: 120000 })).toBe(0);
  });
});
