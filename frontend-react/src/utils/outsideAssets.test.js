import { describe, expect, it } from 'vitest';
import { NBP_RATES } from '../services/bondService.js';
import { outsideAt, outsideDates, outsideRows } from './outsideAssets.js';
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
    expect(rows.TOS.gainPLN).toBeCloseTo(50, 0);
    expect(rows.KRU).toMatchObject({ kind: 'ac_corp_bonds', valuePLN: 1000, gainPLN: 100 });
    expect(rows.PPK.gainPLN).toBe(500);
    expect(rows.Lokata.gainPLN).toBeCloseTo(deposit.interest * 4, 6);
    expect(rows.Mieszkanie.gainPLN).toBeNull();
  });
});

describe('outsideAt', () => {
  it('przed zakupem nic, potem wartość z tego dnia i kapitał z zakupu', () => {
    const only = { bonds: [tos, corp], otherAssets: [deposit], indexes, fxRates: all.fxRates };
    expect(outsideAt(only, '2024-12-31')).toEqual({ value: 0, capital: 0 });
    const a = outsideAt(only, '2025-12-31'), b = outsideAt(only, '2026-07-02');
    expect(a.capital).toBe(1000);
    expect(a.value).toBeCloseTo(1050, 0);
    expect(b.capital).toBe(1000 + 900 + 4000);
  });

  it('dzisiejszy punkt zgadza się z sumą wierszy', () => {
    const sum = outsideRows(all, new Date('2026-07-02T23:59:59')).reduce((s, r) => s + r.valuePLN, 0);
    expect(outsideAt(all, '2026-07-02').value).toBeCloseTo(sum, 6);
  });

  it('aktywa bez historii: stała wartość po obu stronach; bez wskaźników — bez obligacji', () => {
    expect(outsideAt({ otherAssets: [flat] }, '2020-01-01')).toEqual({ value: 500000, capital: 500000 });
    expect(outsideAt({ bonds: [tos], indexes: null }, '2026-01-01').value).toBe(0);
  });
});

it('outsideDates: zakup i pierwsze dni miesięcy, przez przełom roku', () => {
  expect(outsideDates({ bonds: [{ purchaseDate: '2025-11-15' }] }, '2026-02-01')).toEqual(['2025-11-15', '2025-12-01', '2026-01-01']);
  expect(outsideDates({ otherAssets: [flat] }, '2026-02-01')).toEqual([]);
});
