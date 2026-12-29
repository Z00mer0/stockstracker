import { describe, it, expect } from 'vitest';
import { bondPayments, valueBond, defaultEarlyFee, BOND_TAX, NBP_RATES } from './bondService.js';

// Inflacja r/r 5% we wszystkich miesiącach 2024–2025 względem roku wcześniej.
function cpi(from = 2023, to = 2025, yoy = 0.05) {
  const m = new Map();
  for (let y = from; y <= to; y++) {
    for (let mo = 1; mo <= 12; mo++) m.set(`${y}-${String(mo).padStart(2, '0')}`, 100 * (1 + yoy) ** (y - from));
  }
  return { cpi: m, nbp: NBP_RATES };
}

describe('defaultEarlyFee', () => {
  it('emisje od września 2024 mają wyższą opłatę', () => {
    expect(defaultEarlyFee('EDO', '2023-05-10')).toBe(2);
    expect(defaultEarlyFee('EDO', '2024-09-01')).toBe(3);
    expect(defaultEarlyFee('COI', '2024-08-31')).toBe(0.7);
    expect(defaultEarlyFee('COI', '2025-02-01')).toBe(2);
  });
});

describe('valueBond', () => {
  it('okres od marca: styczniowa inflacja z pierwszego ogłoszenia — odsetki jak w tabeli odsetkowej MF', () => {
    // Styczeń 2025: ogłoszone 5,3%, poprawione na 4,9%; styczeń 2026: 2,2% i 2,1%.
    const map = new Map([['2024-01', 100], ['2025-01', 104.9], ['2025-01 r/r', 5.3], ['2026-01', 104.9 * 1.021], ['2026-01 r/r', 2.2]]);
    const interest = (purchaseDate, firstYearRate, margin, day) => valueBond({ type: 'EDO', purchaseDate, count: 1, firstYearRate, margin }, { cpi: map, nbp: [] }, new Date(`${day}T00:00:00`)).valuePerBond - 100;
    expect(interest('2025-03-01', 6.55, 2, '2026-12-29')).toBeCloseTo(10.26, 2);     // EDO0335
    expect(interest('2024-03-01', 6.8, 1.5, '2026-01-15')).toBeCloseTo(13.17, 2);    // EDO0334
  });

  const edo = { type: 'EDO', purchaseDate: '2024-01-15', count: 10, firstYearRate: 6.9, margin: 2 };

  it('drugi rok EDO: marża + inflacja, kapitalizacja po pierwszym roku', () => {
    const v = valueBond(edo, cpi(), new Date('2025-01-15T12:00:00'));
    expect(v.periodIndex).toBe(1);
    expect(v.currentRate).toBeCloseTo(0.07, 6);
    expect(v.valuePerBond).toBeGreaterThan(106.9);
    expect(v.estimated).toBe(false);
  });

  it('wykup dziś = wartość − opłata − 19% od odsetek po opłacie', () => {
    const v = valueBond(edo, cpi(), new Date('2025-07-15T12:00:00'));
    const interest = v.valuePerBond - 100;
    const fee = 2;                              // emisja sprzed września 2024
    expect(v.feeTotal).toBeCloseTo(fee * 10, 6);
    expect(v.taxTotal).toBeCloseTo(BOND_TAX * (interest - fee) * 10, 6);
    expect(v.redeemTodayTotal).toBeCloseTo((v.valuePerBond - fee - BOND_TAX * (interest - fee)) * 10, 6);
  });

  it('IKE/IKZE — bez podatku; własna opłata z listu emisyjnego', () => {
    const v = valueBond({ ...edo, taxFree: true, earlyFee: 1.5 }, cpi(), new Date('2025-07-15T12:00:00'));
    expect(v.taxTotal).toBe(0);
    expect(v.feeTotal).toBeCloseTo(15, 6);
  });

  it('EDO: opłata nie większa niż narosłe odsetki', () => {
    const v = valueBond({ ...edo, purchaseDate: '2025-01-15' }, cpi(), new Date('2025-01-20T12:00:00'));
    expect(v.feeTotal).toBeCloseTo((v.valuePerBond - 100) * 10, 6);
    expect(v.redeemTodayTotal).toBeCloseTo(1000, 6);
  });

  it('COI po 1. okresie: opłata w całości, nawet ponad odsetki', () => {
    const coi = { type: 'COI', purchaseDate: '2024-03-01', count: 1, firstYearRate: 6.3, margin: 1.25 };
    const v = valueBond(coi, cpi(), new Date('2025-03-02T12:00:00'));
    expect(v.periodIndex).toBe(1);
    expect(v.valuePerBond - 100).toBeLessThan(0.7);
    expect(v.feeTotal).toBeCloseTo(0.7, 6);
    expect(v.taxTotal).toBe(0);
    expect(v.redeemTodayTotal).toBeLessThan(100);
  });

  it('w terminie wykupu nie ma opłaty', () => {
    const v = valueBond({ ...edo, purchaseDate: '2014-01-15' }, cpi(2003, 2025), new Date('2025-01-15T12:00:00'));
    expect(v.matured).toBe(true);
    expect(v.feeTotal).toBe(0);
  });

  it('brak inflacji z miesiąca odniesienia → ostatnia znana i znacznik szacunku', () => {
    // 3. okres od 2026-01-15 potrzebuje inflacji z 2025-11, a seria kończy się na 2024-12.
    const v = valueBond(edo, cpi(2023, 2024), new Date('2026-03-01T12:00:00'));
    expect(v.periodIndex).toBe(2);
    expect(v.currentRate).toBeCloseTo(0.07, 6);
    expect(v.estimated).toBe(true);
  });

  it('ROR: po 1. miesiącu stopa NBP, odsetki wypłacane co miesiąc', () => {
    const ror = { type: 'ROR', purchaseDate: '2025-04-10', count: 100, firstYearRate: 5.75, margin: 0 };
    const v = valueBond(ror, cpi(), new Date('2025-06-10T12:00:00'));
    expect(v.periodIndex).toBe(2);
    expect(v.currentRate).toBeCloseTo(0.0525, 6);              // 5,25% od 8.05.2025
    expect(v.paidInterestTotal).toBeCloseTo(100 * 100 * (0.0575 + 0.0525) / 12, 6);
    expect(v.maturityDate).toBe('2026-04-10');
  });

  it('DOR: marża ponad stopę NBP', () => {
    const v = valueBond({ type: 'DOR', purchaseDate: '2026-04-01', count: 1, firstYearRate: 4.15, margin: 0.15 }, cpi(), new Date('2026-06-15T12:00:00'));
    expect(v.currentRate).toBeCloseTo(0.039, 6);
  });

  it('TOS: stałe oprocentowanie z kapitalizacją, w terminie 3 lata', () => {
    const v = valueBond({ type: 'TOS', purchaseDate: '2022-06-01', count: 1, firstYearRate: 5 }, cpi(), new Date('2026-01-01T12:00:00'));
    expect(v.matured).toBe(true);
    expect(v.valuePerBond).toBeCloseTo(100 * 1.05 ** 3, 6);
  });

  it('OTS przed terminem traci odsetki, w terminie dostaje 3/12 roku', () => {
    const ots = { type: 'OTS', purchaseDate: '2026-10-01', count: 1, firstYearRate: 2 };
    expect(valueBond(ots, cpi(), new Date('2026-11-15T12:00:00')).redeemTodayTotal).toBeCloseTo(100, 6);
    expect(valueBond(ots, cpi(), new Date('2027-01-02T12:00:00')).valuePerBond).toBeCloseTo(100.5, 6);
  });

  it('zakup 31. dnia miesiąca nie gubi okresów', () => {
    const v = valueBond({ type: 'ROR', purchaseDate: '2026-01-31', count: 1, firstYearRate: 4, margin: 0 }, cpi(), new Date('2026-03-01T12:00:00'));
    expect(v.periodIndex).toBe(1);
    expect(v.maturityDate).toBe('2027-01-31');
  });
});

describe('valueBond — korporacyjne', () => {
  const corp = { type: 'CORP', purchaseDate: '2025-06-15', maturityDate: '2027-06-15', count: 5, nominal: 1000, firstYearRate: 8, couponsPerYear: 2, buyPrice: 100, price: 101 };

  it('kurs + odsetki narosłe od ostatniej wypłaty', () => {
    const v = valueBond(corp, cpi(), new Date('2026-03-16T00:00:00'));   // połowa okresu 15.12–15.06
    expect(v.valuePerBond).toBeCloseTo(1010 + 20, 0);
    expect(v.plTotal).toBeCloseTo(50, 6);
    expect(v.totalNominal).toBe(5000);
    expect(v.redeemTodayTotal).toBeCloseTo((v.valuePerBond - 0.19 * (v.valuePerBond - 1000)) * 5, 6);
    expect(v.totalValue).toBeCloseTo((1010 + (v.valuePerBond - 1010) * 0.81) * 5, 6);   // podatek tylko od odsetek, nie od kursu
  });

  it('rentowność: po nominale w dniu wypłaty = oprocentowanie złożone w roku', () => {
    const v = valueBond({ ...corp, price: 100 }, cpi(), new Date('2025-12-15T00:00:00'));
    expect(v.ytm).toBeCloseTo(1.04 ** 2 - 1, 4);
  });

  it('po terminie wykupu — nominał', () => {
    const v = valueBond(corp, cpi(), new Date('2027-07-01T12:00:00'));
    expect(v.matured).toBe(true);
    expect(v.totalValue).toBe(5000);
    expect(v.ytm).toBe(null);
  });
});

describe('bondPayments', () => {
  const now = new Date('2026-06-15T12:00:00');

  it('COI: odsetki co rok i wykup z ostatnimi odsetkami, po podatku', () => {
    const coi = { type: 'COI', purchaseDate: '2025-01-10', count: 10, firstYearRate: 6, margin: 1 };
    const p = bondPayments(coi, cpi(), now);
    expect(p.map(x => [x.date, x.kind])).toEqual([['2027-01-10', 'interest'], ['2028-01-10', 'interest'], ['2029-01-10', 'maturity']]);
    expect(p[0].amount).toBeCloseTo(10 * 100 * 0.06 * 0.81, 6);             // inflacja 5% + 1%
    expect(p[2].amount).toBeCloseTo(1000 + 10 * 100 * 0.06 * 0.81, 6);
  });

  it('EDO: tylko wykup, zgodny z wyceną w dniu wykupu', () => {
    const edo = { type: 'EDO', purchaseDate: '2024-01-15', count: 1, firstYearRate: 6.9, margin: 2 };
    const [only, ...rest] = bondPayments(edo, cpi(), now);
    expect(rest).toEqual([]);
    expect(only.date).toBe('2034-01-15');
    expect(only.amount).toBeCloseTo(valueBond(edo, cpi(), new Date('2034-01-16T12:00:00')).redeemTodayTotal, 6);
  });

  it('ROR: wypłata w dniu dzisiejszym jeszcze widoczna', () => {
    const p = bondPayments({ type: 'ROR', purchaseDate: '2026-05-15', count: 1, firstYearRate: 4, margin: 0 }, cpi(), now);
    expect(p).toHaveLength(12);
    expect(p[0]).toMatchObject({ date: '2026-06-15', kind: 'interest' });
  });

  it('korporacyjna: terminy wstecz od wykupu, bez tych sprzed zakupu; po wykupie nic', () => {
    const corp = { type: 'CORP', purchaseDate: '2026-02-01', maturityDate: '2027-06-30', count: 2, nominal: 1000, firstYearRate: 8, couponsPerYear: 2, taxFree: true };
    expect(bondPayments(corp, cpi(), now)).toEqual([
      { date: '2026-06-30', kind: 'interest', amount: 80 }, { date: '2026-12-30', kind: 'interest', amount: 80 }, { date: '2027-06-30', kind: 'maturity', amount: 2080 },
    ]);
    expect(bondPayments(corp, cpi(), new Date('2028-01-01T12:00:00'))).toEqual([]);
  });
});
