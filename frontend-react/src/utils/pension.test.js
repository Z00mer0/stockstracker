import { describe, expect, it } from 'vitest';
import { pensionStats } from './pension.js';

const pension = { own: 4000, employer: 3000, state: 1000 };

describe('pensionStats', () => {
  it('PPK z zyskiem: 70% pracodawcy, bez dopłat, 19% od zysku', () => {
    const s = pensionStats({ category: 'ppk', value: 12000, pension });   // +50%
    expect(s.gain).toBe(4000);
    expect(s.vsOwn).toBe(8000);
    expect(s.refund).toBeCloseTo(6100 * (1.5 - 0.19 * 0.5), 6);
  });

  it('strata — bez podatku', () => {
    expect(pensionStats({ category: 'ppk', value: 6000, pension }).refund).toBeCloseTo(6100 * 0.75, 6);
  });

  it('PPE bez kwoty zwrotu; bez wpłat nic nie zmyślamy', () => {
    expect(pensionStats({ category: 'ppe', value: 5000, pension: { employer: 4000 } })).toEqual({ gain: 1000, vsOwn: 5000, refund: null });
    expect(pensionStats({ category: 'ppk', value: 5000, pension: {} })).toBe(null);
  });
});
