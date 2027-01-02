import { describe, it, expect } from 'vitest';
import { filingYear, lossesFor, priorLossDeduction, taxFor, lossesFromHistory, withLots, saleResult, optimizerPlan, lossSaving, yearEnd, daysLeft } from './taxOptimizer.js';

describe('priorLossDeduction', () => {
  it('strata od 2019: jednorazowo cała (do 5 mln), najpierw najstarsza', () => {
    const r = priorLossDeduction([{ year: 2024, amount: 2400 }, { year: 2021, amount: 1000 }], 2026, 12600 - 6600);
    expect(r.deduction).toBe(3400);
    expect(r.items.map(i => [i.year, i.take, i.lastYear])).toEqual([[2021, 1000, true], [2024, 2400, false]]);
    expect(r.items[0].usesOneTime).toBe(true);
  });
  it('po wykorzystaniu jednorazowego — najwyżej 50% straty', () => {
    const r = priorLossDeduction([{ year: 2022, amount: 1000, deducted: 200, oneTimeUsed: true }], 2026, 5000);
    expect(r.deduction).toBe(500);
  });
  it('strata sprzed 2019 — tylko 50%; starsza niż 5 lat przepada', () => {
    expect(priorLossDeduction([{ year: 2018, amount: 1000 }], 2023, 5000).deduction).toBe(500);
    expect(priorLossDeduction([{ year: 2020, amount: 1000 }], 2026, 5000).deduction).toBe(0);
  });
  it('odlicza tylko tyle, ile jest dochodu; ostrzega, co przepadnie', () => {
    const r = priorLossDeduction([{ year: 2021, amount: 1000 }, { year: 2024, amount: 2400 }], 2026, 700);
    expect(r.deduction).toBe(700);
    expect(r.items[0]).toMatchObject({ take: 700, expiring: 300 });
    expect(r.items[1].take).toBe(0);
    expect(priorLossDeduction([{ year: 2024, amount: 2400 }], 2026, -500).deduction).toBe(0);
  });
});

describe('taxFor', () => {
  it('przykład: 12 600 zrealizowane, −6600 sprzedaż, −1000 strata → 950 zł', () => {
    expect(taxFor(12600 - 6600, [{ year: 2021, amount: 1000, deducted: 0, oneTimeUsed: true }], 2026))
      .toMatchObject({ deduction: 500, base: 5500, tax: 1045 });
    expect(taxFor(12600 - 6600, [{ year: 2021, amount: 1000 }], 2026)).toMatchObject({ base: 5000, tax: 950 });
  });
  it('podstawa i podatek w pełnych złotych', () => {
    expect(taxFor(1000.49, [], 2026)).toMatchObject({ base: 1000, tax: 190 });
    expect(taxFor(1002.5, [], 2026)).toMatchObject({ base: 1003, tax: 191 });
  });
});

describe('lossesFromHistory', () => {
  it('straty z lat poprzednich z odliczeniami po 50%', () => {
    expect(lossesFromHistory({ 2022: -4000, 2023: 1000, 2026: 500 }, 2026))
      .toEqual([{ year: 2022, amount: 4000, deducted: 1000, oneTimeUsed: false }]);
    expect(lossesFromHistory({ 2019: -100, 2026: 10 }, 2026)).toEqual([]);
  });
});

describe('straty na przełomie roku', () => {
  const stored = { asOf: 2026, losses: [{ year: 2023, amount: 4000, deducted: 1000, oneTimeUsed: true }] };
  const at = (year, incomes, today = '2027-01-02', s = stored) => lossesFor(year, { stored: s, incomes, today });
  it('zeznanie za poprzedni rok do końca kwietnia', () => {
    expect([filingYear('2027-01-02'), filingYear('2027-04-30'), filingYear('2027-05-01'), filingYear('2026-12-31')]).toEqual([2026, 2026, 2027, 2026]);
  });
  it('PIT-38 za 2026 w styczniu odlicza wpisane straty tak samo jak w grudniu', () => {
    expect(taxFor(3000, at(2026, { 2026: 3000 }, '2026-12-31'), 2026).tax).toBe(190);      // (3000 − 2000) × 19%
    expect(taxFor(3000, at(2026, { 2026: 3000 }), 2026).tax).toBe(190);
  });
  it('na 2027 zostaje tylko to, czego nie odliczy zeznanie za 2026', () => {
    expect(at(2027, { 2026: 3000 })).toEqual([{ year: 2023, amount: 4000, deducted: 3000, oneTimeUsed: true }]);
    expect(at(2027, { 2026: 500 })[0].deducted).toBe(1500);
    expect(at(2027, {})).toEqual(stored.losses);
  });
  it('strata z 2026 dochodzi do 2027, chyba że wpisano ją ręcznie', () => {
    expect(at(2027, { 2026: -700.456 })).toEqual([...stored.losses, { year: 2026, amount: 700.46, deducted: 0, oneTimeUsed: false }]);
    const typed = { asOf: 2026, losses: [{ year: 2026, amount: 900, deducted: 0, oneTimeUsed: false }] };
    expect(at(2027, { 2026: -700 }, '2027-01-02', typed)).toEqual(typed.losses);
  });
  it('jednorazowe odliczenie z 2026 jest w 2027 wykorzystane', () => {
    const s = { asOf: 2026, losses: [{ year: 2024, amount: 4000, deducted: 0, oneTimeUsed: false }] };
    expect(at(2027, { 2026: 3000 }, '2027-01-02', s)).toEqual([{ year: 2024, amount: 4000, deducted: 3000, oneTimeUsed: true }]);
  });
  it('bez wpisu: historia aplikacji sprzed najbliższego zeznania; dawniejsze lata osobno', () => {
    expect(at(2026, { 2024: -1000, 2026: 5000 }, '2027-01-02', null)).toEqual(at(2026, { 2024: -1000, 2026: 5000 }, '2026-12-31', null));
    expect(at(2027, { 2024: -1000, 2026: 5000 }, '2027-01-02', null)[0].deducted).toBe(1000);
    expect(at(2025, {}, '2027-01-02')).toBeNull();
    expect(at(2026, {}, '2027-05-02', { ...stored, asOf: 2027 })).toBeNull();
  });
});

const USD = 4;
const pos = (over = {}) => ({ key: 'p|AAPL', portfolioId: 'p', symbol: 'AAPL', qty: 10, price: 100, avgPrice: 120, rate: USD, ...over });
const lots = [
  { id: 'a', date: '2024-03-12', qty: 4, price: 150, feePerShare: 1, rate: 3.9 },
  { id: 'b', date: '2025-02-04', qty: 6, price: 100, feePerShare: 0, rate: 4.2 },
];

describe('withLots + saleResult', () => {
  const [p] = withLots([pos()], [{ portfolioId: 'p', symbol: 'AAPL', lots }]);
  it('wynik zakupu po kursach NBP: koszt po kursie zakupu, przychód po dzisiejszym', () => {
    expect(p.lots[0].result).toBeCloseTo(4 * 100 * 4 - 4 * 151 * 3.9, 6);
    expect(p.lots[1].result).toBeCloseTo(6 * 400 - 6 * 420, 6);
  });
  it('FIFO: część pozycji bierze najpierw najstarszy zakup', () => {
    const r = saleResult(p, { qty: 5 });
    expect(r.qty).toBe(5);
    expect(r.result).toBeCloseTo(p.lots[0].result + (400 - 420), 6);
    expect(r.value).toBe(2000);
  });
  it('wskazane zakupy', () => {
    const r = saleResult(p, { lots: { b: 6 } });
    expect(r.result).toBeCloseTo(-120, 6);
    expect(saleResult(p, { lots: { b: 99 } }).qty).toBe(6);
  });
  it('brak kursu → brak wyniku', () => {
    const [q] = withLots([pos({ rate: null })], [{ portfolioId: 'p', symbol: 'AAPL', lots }]);
    expect(saleResult(q, { qty: 10 }).result).toBeNull();
  });
  it('dopasowanie do stanu: nadmiar od najstarszych, brak po średniej (przybliżony)', () => {
    const [less] = withLots([pos({ qty: 7 })], [{ portfolioId: 'p', symbol: 'AAPL', lots }]);
    expect(less.lots.map(l => [l.id, l.qty])).toEqual([['a', 1], ['b', 6]]);
    const [more] = withLots([pos({ qty: 12 })], [{ portfolioId: 'p', symbol: 'AAPL', lots }]);
    expect(more.lots.at(-1)).toMatchObject({ id: '__avg', qty: 2, price: 120, rate: USD, approx: true });
    expect(saleResult(more, { qty: 12 }).approx).toBe(true);
    const [none] = withLots([pos({ symbol: 'X', key: 'p|X' })], []);
    expect(none.lots).toHaveLength(1);
  });
});

describe('optimizerPlan', () => {
  const plPos = (key, cost, price) => ({ key, portfolioId: '', symbol: key, qty: 1, price, avgPrice: cost, rate: 1, lots: [{ id: key, qty: 1, price: cost, feePerShare: 0, rate: 1 }] });
  const positions = [plPos('CDR', 12600, 8400), plPos('NKE', 7500, 5100), plPos('WIN', 1000, 3000)];
  it('przykład ze straty: zmiana podatku dla wyboru i pozycji', () => {
    const plan = optimizerPlan({ realized: 12600, year: 2026, losses: [], positions, selection: { CDR: { qty: 1 }, NKE: { qty: 1 } } });
    expect(plan.selected).toBe(-6600);
    expect(plan.now.tax).toBe(2394);
    expect(plan.after.tax).toBe(1140);
    expect(plan.taxDelta).toBe(-1254);
    expect(plan.rows.find(r => r.key === 'CDR').taxDelta).toBe(-798);
    // niezaznaczona pozycja z zyskiem: o ile wzrósłby podatek
    expect(plan.rows.find(r => r.key === 'WIN').taxDelta).toBe(380);
  });
  it('strata ponad zysk przechodzi na kolejne lata; podatek nie spada poniżej zera', () => {
    const plan = optimizerPlan({ realized: 1000, year: 2026, losses: [], positions, selection: { CDR: { qty: 1 } } });
    expect(plan.after.tax).toBe(0);
    expect(plan.newLoss).toBe(3200);
    expect(plan.rows.find(r => r.key === 'NKE').taxDelta).toBe(0);
  });
});

describe('lossSaving', () => {
  const pos = (key, cost, price, sellBy) => ({ key, symbol: key, qty: 1, price, avgPrice: cost, rate: 1, sellBy, lots: [{ id: key, qty: 1, price: cost, feePerShare: 0, rate: 1 }] });
  const ask = (positions, realized = 10000) => lossSaving({ realized, year: 2026, losses: [], positions, today: '2026-12-10' });
  it('liczy tylko pozycje na minusie, z ceną i przed ostatnim dniem sprzedaży', () => {
    expect(ask([pos('A', 3000, 1000, '2026-12-28'), pos('B', 1000, 5000)])).toBe(380);
    expect(ask([pos('A', 3000, 1000, '2026-12-09'), pos('C', 3000, null)])).toBe(0);
  });
  it('nie obiecuje więcej, niż wynosi podatek', () => {
    expect(ask([pos('A', 90000, 1000)])).toBe(1900);
    expect(ask([pos('A', 3000, 1000)], -500)).toBe(0);
  });
});

describe('yearEnd', () => {
  it('od listopada liczy dni do 31 grudnia', () => {
    expect(yearEnd('2026-10-31')).toBeNull();
    expect(yearEnd('2026-11-18')).toEqual({ year: 2026, days: 43 });
    expect(yearEnd('2026-12-31')).toEqual({ year: 2026, days: 0 });
  });
});

describe('daysLeft', () => {
  it('z dzisiejszym dniem włącznie: 16.12 → GPW 28.12 = 13, USA 30.12 = 15', () => {
    expect(daysLeft('2026-12-16', '2026-12-28')).toBe(13);
    expect(daysLeft('2026-12-16', '2026-12-30')).toBe(15);
    expect(daysLeft('2026-12-28', '2026-12-28')).toBe(1);
    expect(daysLeft('2026-12-29', '2026-12-28')).toBe(0);
    expect(daysLeft('2026-12-29', null)).toBe(0);
  });
});
