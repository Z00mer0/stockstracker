import { describe, it, expect } from 'vitest';
import { simulateReturns, tailRisk, riskShares, stressEpisode, customShock, changeBetween, quantile, ratioSeries } from './portfolioRisk.js';

const start = Date.parse('2025-01-01');
const day = i => new Date(start + i * 864e5).toISOString().slice(0, 10);
// ceny z podanych stóp
const series = (rs, from = 0) => { let p = 100; return [{ date: day(from), price: p }, ...rs.map((r, i) => ({ date: day(from + i + 1), price: (p *= 1 + r) }))]; };
const wave = (n, amp) => Array.from({ length: n }, (_, i) => (i % 20 === 0 ? -amp * 5 : amp * (i % 2 ? 1 : -0.4)));

describe('simulateReturns', () => {
  it('waży stopy wartością i uwzględnia gotówkę', () => {
    const a = { symbol: 'A', value: 50, points: series(Array(130).fill(0.02)) };
    const { days } = simulateReturns([a], 100);
    expect(days).toHaveLength(130);
    expect(days[5].r).toBeCloseTo(0.01);   // połowa portfela w gotówce
  });
  it('dolicza ruch waluty', () => {
    const a = { symbol: 'A', value: 1, points: series(Array(130).fill(0.01)), fx: series(Array(130).fill(-0.01)) };
    expect(simulateReturns([a], 1).days[3].r).toBeCloseTo(1.01 * 0.99 - 1);
  });
  it('papier notowany krócej nie skraca historii', () => {
    const old = { symbol: 'O', value: 60, points: series(Array(300).fill(0.01)) };
    const ipo = { symbol: 'N', value: 40, points: series(Array(130).fill(0), 170) };
    const { days } = simulateReturns([old, ipo], 100);
    expect(days).toHaveLength(300);
    expect(days[0].r).toBeCloseTo(0.01);
    expect(days.at(-1).r).toBeCloseTo(0.006);
  });
  it('za krótka historia — brak wyniku', () => {
    expect(simulateReturns([{ symbol: 'A', value: 1, points: series([0.1]) }], 1).days).toEqual([]);
    expect(tailRisk([])).toBeNull();
  });
});

describe('tailRisk', () => {
  it('kwantyle, średnia w ogonie, najgorszy dzień', () => {
    const days = Array.from({ length: 200 }, (_, i) => ({ date: day(i), r: (i - 20) / 1000 }));
    const t = tailRisk(days);
    expect(t.var95).toBeCloseTo(0.02 - 199 * 0.05 / 1000);
    expect(t.es95).toBeCloseTo(0.0155);     // średnia z −0,020 … −0,011
    expect(t.es95).toBeGreaterThan(t.var95);
    expect(t.worst).toEqual({ date: day(0), loss: 0.02 });
    expect(t.month95).toBeNull();           // mniej niż rok danych
  });
  it('sam wzrost — strata 0, nie ujemna', () => {
    expect(tailRisk(Array.from({ length: 300 }, (_, i) => ({ date: day(i), r: 0.001 })))).toMatchObject({ var95: 0, var99: 0, es95: 0, month95: 0 });
  });
  it('kwantyl z interpolacją', () => expect(quantile([0, 10], 0.25)).toBe(2.5));
});

it('riskShares: zmienniejsza pozycja ma większy udział w ryzyku niż w wartości; suma 1', () => {
  const calm = { symbol: 'C', value: 50, points: series(wave(260, 0.001)) };
  const wild = { symbol: 'W', value: 50, points: series(wave(260, 0.01)) };
  const s = riskShares(simulateReturns([calm, wild], 100));
  expect(s[0]).toMatchObject({ symbol: 'W', weight: 0.5 });
  expect(s[0].risk).toBeGreaterThan(0.85);
  expect(s.reduce((x, y) => x + y.risk, 0)).toBeCloseTo(1);
});

describe('stressEpisode', () => {
  const pts = (a, b) => [{ date: '2020-02-17', price: a }, { date: '2020-03-16', price: b }];
  const ep = { from: '2020-02-21', to: '2020-03-20' };
  it('własne notowania, a gdy ich nie było — indeks rynku; z walutą', () => {
    const r = stressEpisode([
      { symbol: 'OLD', value: 100, points: pts(10, 7), fx: pts(4, 4.4) },
      { symbol: 'NEW', value: 300, points: [{ date: '2023-01-02', price: 5 }], proxy: pts(100, 60) },
    ], ep);
    expect(r.pln).toBeCloseTo(100 * (0.7 * 1.1 - 1) - 120);
    expect(r.proxiedShare).toBe(0.75);
    expect(r.parts[0].symbol).toBe('NEW');
  });
  it('ani notowań, ani indeksu — brak wyniku', () => {
    expect(stressEpisode([{ symbol: 'X', value: 1, points: [], proxy: [] }], ep)).toBeNull();
    expect(changeBetween([], '2020-01-01', '2020-02-01')).toBeNull();
  });
});

it('customShock: spadek akcji i wzmocnienie dolara częściowo się znoszą', () => {
  expect(customShock([{ value: 100, pl: true, fx: false }, { value: 100, pl: false, fx: true }], 10, { dPl: -0.2, dForeign: -0.2, dFx: 0.1 })).toBeCloseTo(-20 - 12 + 1);
});

it('portfel w dolarach: dolarowa akcja nie zależy od złotego, polska — tak', () => {
  expect(customShock([{ value: 100, pl: false, fx: false }, { value: 100, pl: true, fx: true }], 0, { dPl: 0, dForeign: 0, dFx: -0.1 })).toBeCloseTo(-10);
  const usd = [{ date: '2026-01-01', price: 4 }, { date: '2026-01-02', price: 5 }], eur = [{ date: '2026-01-01', price: 4.4 }];
  expect(ratioSeries(null, usd).map(p => p.price)).toEqual([0.25, 0.2]);                       // złoty do dolara
  expect(ratioSeries(eur, usd).map(p => p.price)).toEqual([expect.closeTo(1.1), expect.closeTo(0.88)]);
  expect(ratioSeries(eur, null)).toBe(eur);
});
