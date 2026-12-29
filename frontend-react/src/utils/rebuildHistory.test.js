// Odtwarzanie dawnej wartości portfela: kwoty policzone ręcznie na małych przykładach.
import { describe, it, expect } from 'vitest';
import { rebuildStatus, withRebuilt, withoutOrphanedHistory, withoutRebuilt, historyKey, simulate, pricer } from './rebuildHistory.js';
import { drawdownSeries, historyStats, twrSeries } from './historyStats.js';
import { rebaseRows, snapshotRows, todayCapital } from './capital.js';

const TODAY = '2026-12-28';
const tx = (type, symbol, qty, price, date, x = {}) => ({ id: `${type}${symbol}${date}`, type, symbol, qty, price, currency: 'PLN', date, ...x });
const dep = (price, date, currency = 'PLN') => ({ id: `c${date}`, type: 'CASH', symbol: null, qty: 1, price, currency, date });
const holding = (symbol, qty, avgPrice, currency = 'PLN') => ({ symbol, qty, avgPrice, currency });
const series = (currency, prices) => ({ currency, points: Object.entries(prices).map(([date, price]) => ({ date, price })) });
const data = x => ({ portfolio: { holdings: [] }, transactions: [], cash: {}, snapshots: {}, snapshotsInvested: {}, snapshotsFx: {}, snapshotsCapital: {}, snapshotsCapitalNative: {}, ...x });
const build = (d, s, fx = {}) => { const st = rebuildStatus(d, TODAY); return withRebuilt(d, st, { series: s, fx, today: TODAY }); };
const rowsOf = d => snapshotRows(Object.keys(d.snapshots).map(date => ({ date, total: d.snapshots[date], invested: d.snapshotsInvested[date] ?? null, fx: d.snapshotsFx[date] ?? null, capital: d.snapshotsCapital[date] ?? null, capitalNative: d.snapshotsCapitalNative[date] ?? null })), { transactions: d.transactions });

describe('odtwarzanie wartości', () => {
  // Kupno 100 × 30 zł (kurs dnia 31), potem 40 zł; druga paczka 50 × 40 zł.
  const txs = [tx('BUY', 'PKO.WA', 100, 30, '2025-03-03'), tx('BUY', 'PKO.WA', 50, 40, '2025-03-05')];
  const pko = { 'PKO.WA': series('PLN', { '2025-03-03': 31, '2025-03-04': 36, '2025-03-05': 40, '2025-03-06': 44, '2026-12-23': 60 }) };
  const base = data({ transactions: txs, portfolio: { holdings: [holding('PKO.WA', 150, 5000 / 150)] } });

  it('ilość × kurs z dnia, a zakup bez zapisanej wpłaty nie jest zyskiem', () => {
    const d = build(base, pko);
    expect(d.snapshots).toMatchObject({ '2025-03-03': 3100, '2025-03-04': 3600, '2025-03-05': 6000, '2025-03-06': 6600 });
    expect(d.snapshotsCapital).toMatchObject({ '2025-03-03': 3000, '2025-03-04': 3000, '2025-03-05': 5000 });
    // 36/31, potem dzień z dopłatą 2000 zł: (6000 − 3600 − 2000) / 5600, potem 44/40
    const twr = (twrSeries(rowsOf(d).filter(r => r.date <= '2025-03-06')).at(-1).index - 1) * 100;
    expect(twr).toBeCloseTo((36 / 31 * (1 + 400 / 5600) * 1.1 - 1) * 100, 6);
  });

  it('prawdziwych zapisów nie rusza, a cofnięcie wraca do punktu wyjścia', () => {
    const real = { ...base, snapshots: { '2026-12-22': 8900 }, snapshotsInvested: { '2026-12-22': 5000 }, snapshotsFx: { '2026-12-22': { PLN: 1 } }, snapshotsCapital: { '2026-12-22': 5000 }, snapshotsCapitalNative: { '2026-12-22': { PLN: 5000 } } };
    const d = build(real, pko);
    expect(d.snapshots['2026-12-22']).toBe(8900);
    expect(d.snapshotsRebuilt).not.toContain('2026-12-22');
    expect(d.snapshots['2026-12-23']).toBeUndefined();
    expect(withoutRebuilt(d)).toEqual({ ...real, snapshotsRebuilt: [], historyMeta: null });
    expect(rebuildStatus(d, TODAY)).toMatchObject({ done: true, stale: false });
    expect(rebuildStatus({ ...d, transactions: [...txs, tx('BUY', 'PZU.WA', 1, 40, '2025-04-01')] }, TODAY)).toMatchObject({ stale: true });
    expect(rebuildStatus({ ...d, transactions: [...txs, tx('BUY', 'PZU.WA', 1, 40, '2026-12-23')] }, TODAY)).toMatchObject({ stale: false });
  });

  it('gotówka: wpłata, zakup, sprzedaż i dywidenda bez fałszywych wpłat', () => {
    const t = [dep(10000, '2025-03-03'), tx('BUY', 'PKO.WA', 100, 30, '2025-03-03', { fee: 10 }), tx('DIV', 'PKO.WA', 100, 2, '2025-03-04', { tax: 38 }), tx('SELL', 'PKO.WA', 40, 36, '2025-03-05', { fee: 5 })];
    const d = build(data({ transactions: t, portfolio: { holdings: [holding('PKO.WA', 60, 30.1)] }, cash: { PLN: 8587 } }), pko);
    expect(d.snapshots['2025-03-03']).toBe(10000 - 3010 + 3100);
    expect(d.snapshots['2025-03-04']).toBe(6990 + 162 + 3600);
    expect(d.snapshots['2025-03-05']).toBe(7152 + 1435 + 60 * 40);
    expect([...new Set(d.snapshotsRebuilt.map(x => d.snapshotsCapital[x]))]).toEqual([10000]);
  });

  it('akcje w dolarach: kurs z dnia, a waluta wymieniona z wpłaconych złotych', () => {
    const t = [dep(4000, '2025-03-03'), tx('BUY', 'AAPL', 5, 200, '2025-03-04', { currency: 'USD' })];
    const s = { AAPL: series('USD', { '2025-03-03': 190, '2025-03-04': 200, '2025-03-05': 200, '2025-03-06': 220 }) };
    const fx = { USD: { '2025-03-03': 4, '2025-03-04': 4, '2025-03-05': 3.8, '2025-03-06': 3.8, '2026-12-28': 3.6 } };
    const d = build(data({ transactions: t, portfolio: { holdings: [holding('AAPL', 5, 200, 'USD')] } }), s, fx);
    expect(d.snapshots).toMatchObject({ '2025-03-03': 4000, '2025-03-04': 4000, '2025-03-05': 3800, '2025-03-06': 4180 });
    expect(d.snapshotsCapital['2025-03-06']).toBe(4000);
    expect(d.snapshotsFx['2025-03-05'].USD).toBe(3.8);
  });

  it('złączenie: kapitał wyceniony po kursie z pierwszego zapisu nie udaje zysku', () => {
    // 5 akcji za 1000 $ po 4,00; pierwszy prawdziwy zapis, gdy dolar jest po 3,60.
    const s = { AAPL: series('USD', { '2025-03-04': 200, '2026-12-21': 200, '2026-12-22': 200 }) };
    const fx = { USD: { '2025-03-04': 4, '2026-12-21': 3.6, '2026-12-22': 3.6 } };
    const d = build(data({
      transactions: [tx('BUY', 'AAPL', 5, 200, '2025-03-04', { currency: 'USD' })], portfolio: { holdings: [holding('AAPL', 5, 200, 'USD')] }, cash: { PLN: 500 },
      snapshots: { '2026-12-22': 4100, '2026-12-23': 4100 }, snapshotsCapital: { '2026-12-22': 4100, '2026-12-23': 4100 },
      snapshotsCapitalNative: { '2026-12-22': { USD: 1000, PLN: 500 }, '2026-12-23': { USD: 1000, PLN: 500 } }, snapshotsFx: { '2026-12-22': { PLN: 1, USD: 3.6 } },
    }), s, fx);
    // Gotówka 500 zł, o której historia milczy, to wpłata z dnia łączenia: 4000 + 500.
    expect(d.snapshotsCapital).toMatchObject({ '2026-12-21': 4000, '2026-12-22': 4500, '2026-12-23': 4500 });
    const stats = historyStats(rowsOf(d));
    expect((twrSeries(rowsOf(d)).at(-1).index - 1) * 100).toBeCloseTo(-10, 6);      // tylko spadek dolara
    expect(stats.profit).toBeCloseTo(-400, 6);
    // Kolejny zapis liczy się od ostatniego, więc przesunięcie zostaje.
    const next = todayCapital({ snapshots: rowsOf(d), holdings: d.portfolio.holdings, cash: { PLN: 500 }, transactions: d.transactions, fxRates: { PLN: 1, USD: 3.5 }, today: TODAY });
    expect(next.capital).toBeCloseTo(4500, 6);
  });

  it('dawne zapisy bez kapitału dostają go z odtworzenia', () => {
    const d = build({ ...base, cash: { PLN: 300 }, snapshots: { '2026-12-23': 9300, '2026-12-24': 9400 } }, pko);
    expect(d.snapshotsCapital).toMatchObject({ '2026-12-23': 5300, '2026-12-24': 5300 });
    expect(withoutRebuilt(d).snapshotsCapital).toEqual({});
  });

  it('split: ilości i kursy w tych samych jednostkach', () => {
    const t = [tx('BUY', 'NVDA', 1, 1000, '2025-03-03'), { id: 's', type: 'SPLIT', symbol: 'NVDA', ratio: 10, date: '2025-03-05' }];
    const d = build(data({ transactions: t, portfolio: { holdings: [holding('NVDA', 10, 100)] } }), { NVDA: series('PLN', { '2025-03-03': 100, '2025-03-04': 110, '2025-03-05': 120 }) });
    expect(d.snapshots).toMatchObject({ '2025-03-03': 1000, '2025-03-04': 1100, '2025-03-05': 1200 });
  });

  it('bez notowań albo z kursem niepasującym do transakcji: cena między transakcjami i nazwa na liście', () => {
    const t = [tx('BUY', 'OLD.WA', 10, 100, '2025-03-03'), tx('SELL', 'OLD.WA', 10, 140, '2025-03-07'), tx('BUY', 'SPL.WA', 1, 500, '2025-03-03')];
    const d = build(data({ transactions: t, portfolio: { holdings: [holding('SPL.WA', 1, 500)] } }), { 'SPL.WA': series('PLN', { '2025-03-03': 50, '2025-03-05': 55, '2025-03-07': 60 }) });
    expect(d.snapshots['2025-03-05']).toBe(10 * 120 + 500);
    expect(d.snapshots['2025-03-07']).toBe(1400 + 500);
    expect(d.historyMeta.approx).toEqual(['OLD.WA', 'SPL.WA']);
  });

  it('darmowe akcje po 0,001 zł nie psują wyceny: ani z kursem, ani bez', () => {
    const t = [dep(1000, '2025-03-03'), tx('BUY', 'DNP.WA', 10, 100, '2025-03-03'), tx('BUY', 'DNP.WA', 1, 0.001, '2025-03-05', { skipCashAdjust: true })];
    const d = data({ transactions: t, portfolio: { holdings: [holding('DNP.WA', 11, 90.909)] } });
    const quoted = build(d, { 'DNP.WA': series('PLN', { '2025-03-03': 100, '2025-03-05': 110, '2025-03-07': 120 }) });
    expect([quoted.snapshots['2025-03-05'], quoted.snapshots['2025-03-07']]).toEqual([1210, 1320]);
    expect(build(d, {}).snapshots['2025-03-07']).toBe(1100);
  });

  // Konto w dolarach: 20 akcji po 100 $ + 1000 $ gotówki; kurs dolara zmienia się codziennie.
  it('obsunięcie: wypłata nie jest stratą, a opłata nie jest wypłatą', () => {
    const usd = { currency: 'USD' };
    const run = (...cashOps) => {
      const t = [dep(3000, '2025-03-03', 'USD'), tx('BUY', 'AAPL', 20, 100, '2025-03-03', usd), ...cashOps];
      const d = build(data({ transactions: t, portfolio: { holdings: [holding('AAPL', 20, 100, 'USD')] }, cash: { USD: 1000 + cashOps.reduce((x, c) => x + c.price, 0) } }),
        { AAPL: series('USD', { '2025-03-03': 100, '2025-03-04': 110, '2025-03-05': 110, '2025-03-06': 99, '2026-12-23': 99 }) },
        { USD: { '2025-03-03': 4, '2025-03-04': 3.9, '2025-03-05': 3.6, '2025-03-06': 3.8, '2025-03-07': 3.8 } });
      const rows = snapshotRows(Object.keys(d.snapshots).map(date => ({ date, total: d.snapshots[date], invested: d.snapshotsInvested[date], fx: d.snapshotsFx[date], capital: d.snapshotsCapital[date], capitalNative: d.snapshotsCapitalNative[date] })), { transactions: t, fxRates: { USD: 3.8 }, base: 'USD' });
      return drawdownSeries(rebaseRows(rows, 'USD', { USD: 3.8 })).slice(0, 4).map(p => +p.dd.toFixed(3));
    };
    expect(run()).toEqual([0, 0, 0, -6.875]);                                                              // 2980 / 3200
    expect(run(dep(-1000, '2025-03-05', 'USD'))).toEqual([0, 0, 0, -10]);                                 // zostały same akcje: 99 / 110
    expect(run({ ...dep(-320, '2025-03-05', 'USD'), kind: 'fee' })).toEqual([0, 0, -10, -16.875]);      // 2880 / 3200, potem 2660 / 3200
  });

  it('zamknięte pozycje z XTB (kupno i sprzedaż dopisane parą) liczą się tylko, gdy były otwarte', () => {
    const closed = { fromClosedPosition: true };
    const t = [tx('BUY', 'CDR.WA', 10, 100, '2025-03-03', closed), tx('SELL', 'CDR.WA', 10, 120, '2025-03-05', closed), tx('BUY', 'PKO.WA', 100, 30, '2025-03-03')];
    const d = build(data({ transactions: t, portfolio: { holdings: [holding('PKO.WA', 100, 30)] } }), { ...pko, 'CDR.WA': series('PLN', { '2025-03-03': 100, '2025-03-04': 110, '2025-03-05': 120, '2025-03-06': 130 }) });
    expect(d.snapshots).toMatchObject({ '2025-03-04': 1100 + 3600, '2025-03-06': 4400 });
    expect(d.snapshotsCapital).toMatchObject({ '2025-03-04': 4000, '2025-03-06': 2800 });      // wypłata 1200 zł, zysk 200 zł zostaje w wyniku
  });
});

describe('kiedy odtwarzać', () => {
  const buy = tx('BUY', 'PKO.WA', 10, 30, '2024-01-02');
  const held = { holdings: [holding('PKO.WA', 10, 30)] };
  it('nowe konto, luka i brak luki', () => {
    expect(rebuildStatus(data({ transactions: [buy], portfolio: held }), TODAY)).toMatchObject({ from: '2024-01-02', until: '2026-12-27', fresh: true, done: false, blocked: [] });
    expect(rebuildStatus(data({ transactions: [buy], portfolio: held, snapshots: { '2026-05-01': 1 } }), TODAY)).toMatchObject({ until: '2026-04-30', fresh: false });
    expect(rebuildStatus(data({ transactions: [buy], portfolio: held, snapshots: { '2024-01-03': 1 } }), TODAY)).toBeNull();
    expect(rebuildStatus(data({}), TODAY)).toBeNull();
  });
  it('historia niezgodna z portfelem nie daje wykresu, tylko listę spółek', () => {
    expect(rebuildStatus(data({ transactions: [buy], portfolio: { holdings: [holding('PKO.WA', 25, 30), holding('PZU.WA', 5, 40)] } }), TODAY).blocked.sort()).toEqual(['PKO', 'PZU']);
  });
  it('drobna spółka z niepełną historią nie zabiera wykresu, duża — tak', () => {
    const big = tx('BUY', 'PKO.WA', 100, 100, '2024-01-02'), st = (...t) => rebuildStatus(data({ transactions: [big, ...t], portfolio: { holdings: [holding('PKO.WA', 100, 100)] } }), TODAY);
    expect(st(tx('BUY', 'CDR.WA', 1, 200, '2024-02-02'))).toMatchObject({ blocked: [], rough: ['CDR'] });          // 200 z 10 200 zł
    expect(st(tx('BUY', 'CDR.WA', 10, 200, '2024-02-02'))).toMatchObject({ blocked: ['CDR'], rough: [] });
    expect(st(tx('SELL', 'CDR.WA', 10, 200, '2024-02-02'))).toMatchObject({ blocked: ['CDR'], rough: [] });        // sprzedaż bez zakupu
  });
  it('pojedyncza wartość wpisana ręcznie zostaje, a dni wokół niej są odtwarzane', () => {
    const d = data({ transactions: [buy], portfolio: held, snapshots: { '2024-01-04': 777, '2026-12-22': 400, '2026-12-23': 400 } });
    expect(rebuildStatus(d, TODAY).until).toBe('2026-12-21');
    const out = build(d, { 'PKO.WA': series('PLN', { '2024-01-03': 31, '2024-01-04': 32, '2024-01-05': 33 }) });
    expect(out.snapshots).toMatchObject({ '2024-01-03': 310, '2024-01-04': 777, '2024-01-05': 330, '2026-12-22': 400 });
    expect(out.snapshotsRebuilt).not.toContain('2024-01-04');
  });
  it('najwyżej 10 lat wstecz, starsze zakupy są już w stanie początkowym', () => {
    const d = data({ transactions: [tx('BUY', 'PKO.WA', 10, 30, '2010-01-04')], portfolio: held });
    expect(rebuildStatus(d, TODAY).from).toBe('2016-12-30');
    expect(build(d, { 'PKO.WA': series('PLN', { '2016-12-30': 28, '2017-01-02': 29 }) }).snapshots).toMatchObject({ '2016-12-30': 280, '2017-01-02': 290 });
  });
  it('odcisk nie zależy od kolejności', () => {
    const b = tx('BUY', 'PZU.WA', 1, 1, '2024-02-02');
    expect(historyKey([buy, b], TODAY)).toBe(historyKey([b, buy], TODAY));
    expect(historyKey([buy, b], TODAY)).not.toBe(historyKey([buy, { ...b, qty: 2 }], TODAY));
  });
});

it('5000 transakcji i 10 lat liczy się szybko', () => {
  const txs = [], pts = {};
  for (let i = 0; i < 2600; i++) { const d = new Date(Date.UTC(2016, 11, 30) + i * 1.4 * 864e5).toISOString().slice(0, 10); pts[d] = 100 + i % 50; }
  const days = Object.keys(pts);
  for (let i = 0; i < 5000; i++) txs.push({ ...tx(i % 3 === 2 ? 'SELL' : 'BUY', `S${i % 40}.WA`, 1, 100, days[i % days.length]), id: String(i) });
  const s = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`S${i}.WA`, series('PLN', pts)]));
  const t0 = performance.now();
  simulate(txs, days, { ...pricer(txs, s, () => 1), rate: () => 1 });
  expect(performance.now() - t0).toBeLessThan(3000);
});

describe('withoutOrphanedHistory', () => {
  it('bez transakcji odtworzone dni znikają, prawdziwe zostają', () => {
    const data = { transactions: [], snapshots: { '2024-01-02': 5, '2024-05-05': 9 }, snapshotsRebuilt: ['2024-01-02'], historyMeta: { from: '2024-01-02', until: '2024-05-04', key: 'x', shift: null, filled: [], approx: [] } };
    expect(withoutOrphanedHistory(data, '2024-05-06')).toMatchObject({ snapshots: { '2024-05-05': 9 }, snapshotsRebuilt: [], historyMeta: null });
    const kept = { ...data, transactions: [{ type: 'BUY', symbol: 'PKO.WA', qty: 1, price: 5, currency: 'PLN', date: '2024-01-02' }] };
    expect(withoutOrphanedHistory(kept, '2024-05-06')).toBe(kept);
  });
});

describe('plik od połowy historii', () => {
  it('wykres zaczyna się z plikiem, a starsze akcje są w wartości od pierwszego dnia', () => {
    const old = { ...tx('BUY', 'AAA.WA', 10, 20, '2024-03-01'), skipCashAdjust: true, position: '1' };
    const data = { transactions: [old, tx('BUY', 'AAA.WA', 5, 30, '2026-01-05')], portfolio: { holdings: [{ symbol: 'AAA.WA', qty: 15, currency: 'PLN', avgPrice: 23.33 }] }, snapshots: {} };
    expect(rebuildStatus(data, TODAY).from).toBe('2026-01-05');
    expect(rebuildStatus({ ...data, transactions: [old], portfolio: { holdings: [{ symbol: 'AAA.WA', qty: 10 }] } }, TODAY).from).toBe('2024-03-01');
    expect(simulate(data.transactions, ['2026-01-05'], { price: () => 30, rate: () => 1 })['2026-01-05']).toMatchObject({ total: 450, capital: 350 });
  });
});
