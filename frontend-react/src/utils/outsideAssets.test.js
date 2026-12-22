import { describe, expect, it } from 'vitest';
import { NBP_RATES, redeemAmount } from '../services/bondService.js';
import { addOutside, outsideAt, outsideDates, outsideRows, withoutFixed } from './outsideAssets.js';
import { withDepositValue } from './deposits.js';

const indexes = { cpi: new Map(), nbp: NBP_RATES };
const tos = { id: '1', type: 'TOS', name: 'TOS', purchaseDate: '2025-01-01', count: 10, firstYearRate: 5 };
const corp = { id: '2', type: 'CORP', name: 'KRU', purchaseDate: '2026-01-01', maturityDate: '2028-01-01', count: 1, nominal: 1000, firstYearRate: 0, buyPrice: 90, price: 100 };
const deposit = withDepositValue({ id: '3', name: 'Lokata', category: 'savings', value: 1000, currency: 'EUR', deposit: { kind: 'term', rate: 10, startDate: '2026-01-01', endDate: '2027-01-01', belka: false } }, '2026-07-02');
const ppk = { id: '4', name: 'PPK', category: 'ppk', value: 1500, currency: 'PLN', pension: { own: 700, employer: 300 } };
const flat = { id: '5', name: 'Mieszkanie', category: 'real_estate', value: 500000, currency: 'PLN' };
const all = { bonds: [tos, corp], otherAssets: [deposit, ppk, flat], indexes, fxRates: { PLN: 1, EUR: 4 } };

describe('outsideRows', () => {
  it('wartość i zysk każdego składnika; nieruchomość bez zysku', () => {
    const rows = Object.fromEntries(outsideRows(all, new Date('2026-01-01T12:00:00')).map(r => [r.name, r]));
    expect(rows.TOS.gainPLN).toBeCloseTo(50 * 0.81, 0);              // odsetki po podatku
    expect(rows.KRU).toMatchObject({ kind: 'ac_corp_bonds', valuePLN: 1000, gainPLN: 100 });
    expect(rows.PPK.gainPLN).toBe(500);
    expect(rows.Lokata.gainPLN).toBeCloseTo(deposit.interest * 4, 6);
    expect(rows.Mieszkanie.gainPLN).toBeNull();
  });
});

describe('outsideAt', () => {
  it('przed zakupem nic, potem wartość z tego dnia i kapitał z zakupu', () => {
    const only = { bonds: [tos, corp], otherAssets: [deposit], indexes, fxRates: all.fxRates };
    expect(outsideAt(only, '2024-12-31')).toEqual({ value: 0, capital: 0, fixed: 0 });
    const a = outsideAt(only, '2025-12-31'), b = outsideAt(only, '2026-07-02');
    expect(a.capital).toBe(1000);
    expect(a.value).toBeCloseTo(1000 + 50 * 0.81, 0);
    expect(b.capital).toBe(1000 + 900 + 4000);
  });

  it('dzisiejszy punkt zgadza się z sumą wierszy', () => {
    const sum = outsideRows(all, new Date('2026-07-02T23:59:59')).reduce((s, r) => s + r.valuePLN, 0);
    expect(outsideAt(all, '2026-07-02').value).toBeCloseTo(sum, 6);
  });

  it('aktywa bez historii: stała wartość po obu stronach; bez wskaźników — bez obligacji', () => {
    expect(outsideAt({ otherAssets: [flat] }, '2020-01-01')).toEqual({ value: 500000, capital: 500000, fixed: 500000 });
    expect(outsideAt({ bonds: [tos], indexes: null }, '2026-01-01').value).toBe(0);
  });
});

it('wypłata odsetek i wykup w terminie nie zmieniają zysku (skarbowa i korporacyjna)', () => {
  const profit = (b, d) => { const o = outsideAt({ bonds: [b], indexes }, d); return o.value - o.capital; };
  const coi = { type: 'COI', purchaseDate: '2025-01-10', count: 10, firstYearRate: 6, margin: 6 };
  expect(profit(coi, '2026-01-09')).toBeCloseTo(60 * 0.81, 0);
  expect(profit(coi, '2026-01-10')).toBeCloseTo(60 * 0.81, 0);                 // na konto doszło 48,60 zł po podatku
  expect(profit({ ...coi, taxFree: true }, '2026-01-10')).toBeCloseTo(60, 0);
  const c = { type: 'CORP', purchaseDate: '2025-06-15', maturityDate: '2027-06-15', count: 1, nominal: 1000, firstYearRate: 8, couponsPerYear: 2, taxFree: true };
  expect(profit(c, '2025-12-14')).toBeCloseTo(40, 0);
  expect(profit(c, '2025-12-15')).toBeCloseTo(40, 0);
  expect(profit(c, '2027-07-01')).toBeCloseTo(160, 0);
  const taxed = { ...c, taxFree: false };
  expect(profit(taxed, '2025-12-14')).toBeCloseTo(40 * 0.81, 0);
  expect(profit(taxed, '2025-12-15')).toBeCloseTo(40 * 0.81, 0);
  // kapitalizacja: podatek od wszystkich lat naraz przy wykupie
  const t3 = { ...tos, purchaseDate: '2023-01-10' }, net = 1000 * (1.05 ** 3 - 1) * 0.81;
  expect(profit(t3, '2026-01-09')).toBeCloseTo(net, 0);
  const closed = { ...t3, closed: { date: '2026-01-10', amount: redeemAmount(t3, indexes, '2026-01-10') } };
  expect(profit(closed, '2026-01-10')).toBeCloseTo(net, 6);
});

it('outsideDates: zakup, końce miesięcy przez przełom roku, ostatnie 30 dni codziennie', () => {
  const d = outsideDates({ bonds: [{ purchaseDate: '2025-10-15' }] }, '2026-02-10');
  expect(d.slice(0, 4)).toEqual(['2025-10-15', '2025-10-31', '2025-11-30', '2025-12-31']);
  expect(d.slice(4)).toHaveLength(30);
  expect(d.at(-1)).toBe('2026-02-09');
  expect(outsideDates({ bonds: [{ purchaseDate: '2026-02-08' }] }, '2026-02-10')).toEqual(['2026-02-08', '2026-02-09']);
  expect(outsideDates({ otherAssets: [flat] }, '2026-02-01')).toEqual([]);
});

describe('addOutside', () => {
  const input = { bonds: [tos], otherAssets: [flat], indexes, fxRates: { PLN: 1 } };

  it('dokłada resztę majątku do zapisów; do procentów bez mieszkania', () => {
    const [a, b] = addOutside([{ date: '2025-01-01', total: 100, capital: 90 }, { date: '2025-12-31', total: 200, capital: null }], input, { today: '2026-01-01' });
    expect(a).toMatchObject({ capital: 90 + 1000 + 500000, fixed: 500000 });
    expect(b.total).toBeCloseTo(200 + 1000 + 50 * 0.81 + 500000, 0);
    expect(b.capital).toBeNull();
    expect(withoutFixed(b).total).toBeCloseTo(1200 + 50 * 0.81, 0);
  });

  it('bez zapisów: dni z wyceny obligacji, ostatni to dziś', () => {
    const rows = addOutside([], input, { listed: 300, today: '2025-03-10' });
    expect(rows[0]).toMatchObject({ date: '2025-01-01', capital: 300 + 1000 + 500000 });
    expect(rows.at(-1).date).toBe('2025-03-10');
  });
});
