import { describe, it, expect } from 'vitest';
import { dateAxisLabels } from './axisLabels.js';

const days = n => Array.from({ length: n }, (_, i) => ({ date: `d${i}` }));

describe('dateAxisLabels', () => {
  it('pierwsza i ostatnia data zawsze, najwyżej 7 etykiet', () => {
    const l = dateAxisLabels(days(100), 1200);
    expect(l).toHaveLength(7);
    expect(l[0]).toEqual({ i: 0, date: 'd0', anchor: 'start' });
    expect(l.at(-1)).toEqual({ i: 99, date: 'd99', anchor: 'middle' });
  });
  it('na wąskim wykresie etykiety nie zachodzą na siebie', () => {
    const width = 290, l = dateAxisLabels(days(80), width);
    const x = l.map(d => (d.i / 79) * width);
    x.slice(1).forEach((v, k) => expect(v - x[k]).toBeGreaterThan(55));
  });
  it('krótkie dane bez powtórek', () => {
    expect(dateAxisLabels(days(1), 800)).toHaveLength(1);
    expect(dateAxisLabels(days(3), 800).map(d => d.i)).toEqual([0, 1, 2]);
    expect(dateAxisLabels([], 800)).toEqual([]);
  });
});
