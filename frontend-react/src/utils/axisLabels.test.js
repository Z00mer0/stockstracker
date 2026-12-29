import { describe, it, expect } from 'vitest';
import { axisDate, dateAxisLabels, roundTicks } from './axisLabels.js';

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

it('roundTicks: okrągłe kwoty w zakresie wykresu', () => {
  expect(roundTicks(480, 15900)).toEqual([5000, 10000, 15000]);
  expect(roundTicks(14210, 15100)).toEqual([14250, 14500, 14750, 15000]);
  expect(roundTicks(5, 5)).toEqual([]);
  roundTicks(1_234_000, 1_300_000).forEach(v => expect(v % 10000).toBe(0));
});

it('axisDate: rok dopiero przy danych dłuższych niż rok', () => {
  const span = (a, b) => [{ date: a }, { date: b }];
  expect(axisDate('2024-03-20', span('2024-03-20', '2026-12-28'), 'pl-PL')).toBe('03.2024');
  expect(axisDate('2026-03-20', span('2026-01-02', '2026-12-28'), 'pl-PL')).toBe('20 mar');
});

it('roundTicks: oś przez zero ma zero bez minusa', () => {
  expect(roundTicks(-28000, 104000)).toEqual([0, 50000, 100000]);
});
