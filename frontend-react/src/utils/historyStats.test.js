import { describe, it, expect } from 'vitest';
import { drawdownSeries, historyStats, maxDrawdown, twrSeries, mwrPct } from './historyStats.js';

const row = (date, total, capital) => ({ date, total, capital });

describe('historyStats', () => {
  it('wpłata nie jest zyskiem', () => {
    const s = historyStats([row('2026-01-01', 1000, 1000), row('2026-01-02', 2000, 2000)]);
    expect(s.profit).toBe(0);
    expect(s.twrPct).toBeCloseTo(0, 10);
  });

  it('zysk przed wpłatą zostaje, wpłata go nie rozwadnia', () => {
    const s = historyStats([
      row('2026-01-01', 1000, 1000),
      row('2026-01-02', 1100, 1000),   // +10%
      row('2026-01-03', 2100, 2000),   // wpłata 1000, bez zmiany cen
    ]);
    expect(s.profit).toBe(100);
    expect(s.twrPct).toBeCloseTo(10, 10);
  });

  it('wypłata nie jest obsunięciem', () => {
    const s = historyStats([row('2026-01-01', 1000, 1000), row('2026-01-02', 500, 500)]);
    expect(s.mdd).toBeNull();
    expect(s.twrPct).toBeCloseTo(0, 10);
  });

  it('prawdziwe obsunięcie liczone od szczytu', () => {
    const s = historyStats([row('2026-01-01', 1000, 1000), row('2026-01-02', 800, 1000), row('2026-01-03', 900, 1000)]);
    expect(s.mdd.pct).toBeCloseTo(20, 10);
    expect(s.mdd).toMatchObject({ from: '2026-01-01', to: '2026-01-02' });
  });

  it('CAGR z TWR w skali roku, dopiero od 90 dni', () => {
    const year = historyStats([row('2025-01-01', 1000, 1000), row('2026-01-01', 1100, 1000)]);
    expect(year.cagr).toBeCloseTo(10, 10);
    const short = historyStats([row('2026-01-01', 1000, 1000), row('2026-03-01', 1100, 1000)]);
    expect(short.cagr).toBeNull();
  });

  it('krótki okres z wpłatami: CAGR nie eksploduje jak wcześniej', () => {
    // Stary wzór: (wartość / koszt)^(365/dni) — przy kapitale dokładanym po
    // drodze dawał +74% dla okresu z wynikiem +2,3%.
    const s = historyStats([row('2026-01-01', 10000, 10000), row('2026-04-01', 30690, 30000)]);
    expect(s.twrPct).toBeCloseTo(2.3, 10);
    // Poniżej roku stopa w skali roku byłaby fikcją — CAGR nie ma.
    expect(s.cagr).toBeNull();
  });

  it('CAGR od pełnego roku', () => {
    const s = historyStats([row('2025-01-01', 10000, 10000), row('2026-07-02', 12100, 10000)]);
    expect(s.days).toBe(547);
    expect(s.cagr).toBeCloseTo((Math.pow(1.21, 365 / 547) - 1) * 100, 8);
  });

  it('pusta lista', () => {
    expect(historyStats([])).toMatchObject({ profit: null, twrPct: null, cagr: null, series: [] });
  });
});

describe('twrSeries', () => {
  it('indeks zaczyna od 1 i łańcuchuje dzienne stopy', () => {
    const s = twrSeries([row('a', 100, 100), row('b', 110, 100), row('c', 121, 100)]);
    expect(s.map(p => +p.index.toFixed(10))).toEqual([1, 1.1, 1.21]);
  });
});

describe('twrSeries — wpłaty', () => {
  it('duża wpłata do małego portfela nie zeruje wyniku', () => {
    // 1000 zł, dopłata 99 000 zł, tego dnia −1% całości
    const s = twrSeries([row('a', 1000, 1000), row('b', 99000, 100000)]);
    expect(s[1].index).toBeCloseTo(0.99, 6);
  });
  it('wypłata liczy się od wartości sprzed niej', () => {
    // 1000 → +10% → wypłata 600
    expect(twrSeries([row('a', 1000, 1000), row('b', 500, 400)])[1].index).toBeCloseTo(1.1, 6);
  });
});

describe('mwrPct (zmodyfikowany Dietz)', () => {
  it('bez wpłat równa się zwykłej stopie', () => {
    expect(mwrPct([{ date: '2026-01-01', total: 1000, capital: 1000 }, { date: '2026-12-31', total: 1100, capital: 1000 }])).toBeCloseTo(10, 6);
  });

  it('wpłata w połowie okresu waży połowę', () => {
    // zysk 100 na kapitale 1000 + 0,5 × 1000 = 6,67%
    const r = mwrPct([
      { date: '2026-01-01', total: 1000, capital: 1000 },
      { date: '2026-01-06', total: 2000, capital: 2000 },
      { date: '2026-01-11', total: 2100, capital: 2000 },
    ]);
    expect(r).toBeCloseTo(100 / 1500 * 100, 6);
  });

  it('za mało danych → null', () => {
    expect(mwrPct([{ date: '2026-01-01', total: 1000, capital: 1000 }])).toBe(null);
  });
});

it('drawdownSeries: spadek od dotychczasowego szczytu, dno jak w maxDrawdown', () => {
  const s = [1000, 1250, 1000, 1100, 1300].map((v, i) => row(`2026-01-0${i + 1}`, v, 1000));
  const dd = drawdownSeries(s);
  expect(dd.map(p => p.dd)).toEqual([0, 0, -20, -12, 0]);
  expect(dd[3].peak).toBe('2026-01-02');
  expect(maxDrawdown(s)).toEqual({ pct: 20, from: '2026-01-02', to: '2026-01-03' });
  expect(drawdownSeries([])).toEqual([]);
  expect(maxDrawdown([])).toBeNull();
});

it('puste konto: grosze po wypłacie nie robią skoku stopy zwrotu', () => {
  const s = twrSeries([row('2026-01-01', 1000, 1000), row('2026-01-02', 0.08, 0.08), row('2026-01-03', 1.19, 0.08), row('2026-01-04', 501.19, 500.08), row('2026-01-05', 551.31, 500.08)]);
  expect(s.at(-1).index).toBeCloseTo(1.1, 3);
});

it('obsunięcie: wpłata i wypłata nie zmieniają straty, duża wpłata zmniejsza jej udział', () => {
  const dd = drawdownSeries([row('2026-01-01', 1000, 1000), row('2026-01-02', 1200, 1000), row('2026-01-03', 900, 1000), row('2026-01-04', 4500, 4600), row('2026-01-05', 500, 600), row('2026-01-06', 900, 600)]);
  expect(dd.map(p => p.loss)).toEqual([0, 0, -300, -300, -300, 0]);
  expect(dd.map(p => p.dd)).toEqual([0, 0, -25, -6.25, -6.25, 0]);      // 300 z 1200, potem 300 z 4800
  expect(dd[4].peak).toBe('2026-01-02');
});

it('obsunięcie: konto opróżnione po stracie i zasilone od nowa nie zostaje przy −99%', () => {
  const rows = [row('2026-01-01', 1000, 1000), row('2026-01-02', 100, 1000), row('2026-01-03', 0, 900), row('2026-01-04', 9000, 9900), row('2026-01-05', 8000, 9900)];
  expect(drawdownSeries(rows).map(p => +p.dd.toFixed(1))).toEqual([0, -90, -90, -9.1, -19.2]);
  expect(maxDrawdown(rows).pct).toBe(90);
});
