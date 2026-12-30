import { describe, it, expect } from 'vitest';
import { annualPct, drawdownSeries, historyStats, maxDrawdown, rowsSince, twrSeries } from './historyStats.js';

const row = (date, total, capital) => ({ date, total, capital });

describe('historyStats', () => {
  it('wpłata nie jest zyskiem', () => {
    expect(historyStats([row('2026-01-01', 1000, 1000), row('2026-01-02', 2000, 2000)])).toMatchObject({ profit: 0, pct: 0, base: 2000 });
  });

  it('procent od największej kwoty, która pracowała', () => {
    // +100 zł przy 1000 zł, potem wpłata 1000 zł bez zmiany cen, potem wypłata 1500 zł
    const rows = [row('2026-01-01', 1000, 1000), row('2026-01-02', 1100, 1000), row('2026-01-03', 2100, 2000), row('2026-01-04', 600, 500)];
    const { series, pct, profit } = historyStats(rows);
    expect(series.map(p => p.pct)).toEqual([0, 10, 5, 5]);
    expect([pct, profit]).toEqual([5, 100]);
  });

  it('strata nigdy nie przekracza 100%, także po opróżnieniu konta i nowej wpłacie', () => {
    const { series } = historyStats([row('2026-01-01', 1000, 1000), row('2026-01-02', 5, 1000), row('2026-01-03', 9005, 10000), row('2026-01-04', 0, 10000)]);
    expect(series.map(p => +p.pct.toFixed(2))).toEqual([0, -99.5, -9.95, -100]);
  });

  it('cała historia dolicza zysk sprzed pierwszego zapisu, okres — nie', () => {
    const rows = [row('2026-01-01', 1200, 1000), row('2026-01-02', 1300, 1000)];
    expect(historyStats(rows, { whole: true })).toMatchObject({ profit: 300, pct: 30, base: 1000 });
    expect(historyStats(rows)).toMatchObject({ profit: 100, base: 1200 });
  });

  it('dzień bez znanego kapitału nie gubi wpłaty', () => {
    const rows = [row('2026-01-01', 1000, 1000), row('2026-01-02', 2000, null), row('2026-01-03', 2000, 2000)];
    expect(historyStats(rows)).toMatchObject({ profit: 0, base: 2000 });
  });

  it('puste konto z groszami nie ma procentu', () => {
    expect(historyStats([row('2026-01-01', 0.08, 0.08), row('2026-01-31', 1.19, 0.08)])).toMatchObject({ pct: null });
  });

  it('wypłata nie jest obsunięciem', () => {
    expect(historyStats([row('2026-01-01', 1000, 1000), row('2026-01-02', 500, 500)])).toMatchObject({ mdd: null, profit: 0 });
  });

  it('prawdziwe obsunięcie liczone od szczytu', () => {
    const s = historyStats([row('2026-01-01', 1000, 1000), row('2026-01-02', 800, 1000), row('2026-01-03', 900, 1000)]);
    expect(s.mdd.pct).toBeCloseTo(20, 10);
    expect(s.mdd).toMatchObject({ from: '2026-01-01', to: '2026-01-02' });
  });

  it('stopa roczna: od pełnego roku, z datami wpłat', () => {
    expect(annualPct([row('2026-01-01', 1000, 1000), row('2026-12-30', 1100, 1000)])).toBeNull();
    expect(annualPct([row('2025-01-01', 1000, 1000), row('2026-01-01', 1100, 1000)])).toBeCloseTo(10, 1);
    // Wpłata 1000 zł po roku, bez wyniku: zysk 100 zł zrobił pierwszy tysiąc w dwa lata, drugi pracował rok.
    const late = annualPct([row('2024-01-01', 1000, 1000), row('2025-01-01', 2100, 2000), row('2026-01-01', 2100, 2000)]);
    expect(late).toBeCloseTo(3.28, 1);
    // Strata po dużej, późnej wpłacie też daje wynik, a nie „—”.
    expect(annualPct([row('2022-08-25', 1000, 1000), row('2024-08-05', 10, 2500), row('2026-11-01', 100010, 102500), row('2026-12-28', 82000, 102500)])).toBeLessThan(0);
  });

  it('pusta lista i jeden zapis', () => {
    expect(historyStats([])).toMatchObject({ profit: null, pct: null, series: [] });
    expect(historyStats([row('2026-01-01', 1000, 1000)]).pct).toBeNull();
  });
});

it('rowsSince: okres zaczyna się od ostatniego zapisu sprzed niego', () => {
  const rows = ['2025-12-30', '2026-01-02', '2026-01-05'].map(date => ({ date }));
  expect(rowsSince(rows, '2025-12-31')).toEqual(rows);
  expect(rowsSince(rows, '2026-01-03').map(r => r.date)).toEqual(['2026-01-02', '2026-01-05']);
  expect(rowsSince(rows, '')).toEqual(rows);
  expect(rowsSince([], '2026-01-01')).toEqual([]);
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

it('drawdownSeries: spadek od dotychczasowego szczytu, dno jak w maxDrawdown', () => {
  const s = [1000, 1250, 1000, 1100, 1300].map((v, i) => row(`2026-01-0${i + 1}`, v, 1000));
  const dd = drawdownSeries(s);
  expect(dd.map(p => p.dd)).toEqual([0, 0, -20, -12, 0]);
  expect(dd[3].peak).toBe('2026-01-02');
  expect(maxDrawdown(s)).toEqual({ pct: 20, loss: -250, from: '2026-01-02', to: '2026-01-03' });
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
