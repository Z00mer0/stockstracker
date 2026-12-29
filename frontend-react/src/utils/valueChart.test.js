import { describe, expect, it } from 'vitest';
import { paidText, valueScale } from './valueChart.js';

describe('valueScale', () => {
  it('same wpłaty, zysk albo strata: obie linie na osi, granice jak dotąd', () => {
    expect(valueScale([20000, 34400], [18000, 25200])).toEqual({ min: 18000 * 0.992, max: 34400 * 1.008, showPaid: true });
    expect(valueScale([12800, 12900], [20000, 20000])).toMatchObject({ showPaid: true, max: 20160 });
  });

  it('wyjęte więcej, niż wpłacono: oś schodzi pod zero, a wartość zostaje czytelna', () => {
    const s = valueScale([1000, 103400, 21388], [900, 87300, -27476]);
    expect(s.showPaid).toBe(true);
    expect(s.min).toBeLessThan(-27476);
    expect((103400 - 1000) / (s.max - s.min)).toBeGreaterThan(0.7);
  });

  it('wyjęty dokładnie wkład: zero mieści się na osi', () => {
    expect(valueScale([50000, 65600, 25000], [40000, 40000, 0])).toMatchObject({ showPaid: true, min: 0 });
  });

  it('linia, która spłaszczyłaby wartość, zostaje poza osią', () => {
    for (const paid of [-27476, 0, 5000]) {
      expect(valueScale([21300, 21388], [paid, paid])).toEqual({ min: 21300 * 0.992, max: 21388 * 1.008, showPaid: false });
    }
  });

  it('bez danych o wpłatach i przy samych zerach nie ma NaN', () => {
    expect(valueScale([100, 120], [null, null]).showPaid).toBe(false);
    expect(valueScale([100, 120]).showPaid).toBe(false);
    expect(valueScale([0, 0], [0, 0])).toEqual({ min: 0, max: 0, showPaid: true });
    expect(valueScale([0.01, 0.01], [-10000, -10000])).toMatchObject({ showPaid: false });
  });
});

it('paidText: kwota zawsze bez minusa, grosze wokół zera to zero', () => {
  expect(paidText(12000)).toEqual({ label: 'paid_net', amount: 12000 });
  expect(paidText(-27476)).toEqual({ label: 'paid_out_more', amount: 27476 });
  expect(paidText(0)).toEqual({ label: 'paid_net', amount: 0 });
  expect(paidText(-0.3)).toEqual({ label: 'paid_net', amount: 0 });
});
