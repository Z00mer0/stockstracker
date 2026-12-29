import { describe, expect, it } from 'vitest';
import { withLive } from '../../../api/fx.js';

const daily = { PLN: 4.16, EUR: 0.938, GBP: 0.78, JPY: 163 };
const pln = (r, c) => r.PLN / (r[c] ?? 1);

describe('kursy walut', () => {
  it('główne waluty po kursie rynkowym, pozostałe po dziennym', () => {
    const r = withLive(daily, { USD: 4.1686, EUR: 4.4325 });
    expect(pln(r, 'USD')).toBeCloseTo(4.1686, 6);
    expect(pln(r, 'EUR')).toBeCloseTo(4.4325, 6);
    expect(pln(r, 'GBP')).toBeCloseTo(4.16 / 0.78, 6);
    expect(pln(r, 'JPY')).toBeCloseTo(4.16 / 163, 6);
  });
  it('bez kursu rynkowego albo przy oczywiście błędnym zostaje dzienny', () => {
    for (const live of [{}, { USD: undefined }, { USD: 41.7, EUR: 0 }]) {
      const r = withLive(daily, live);
      for (const c of ['USD', 'EUR', 'GBP', 'JPY']) expect(pln(r, c)).toBeCloseTo(pln(daily, c), 9);
    }
  });
});
