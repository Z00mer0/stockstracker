import { describe, expect, it } from 'vitest';
import { bondPayments, NBP_RATES, redeemAmount, valueBond } from '../services/bondService.js';
import { pendingInterest, redeemBond, reopenBond, settleInterest } from './bondCash.js';
import { outsideAt } from './outsideAssets.js';

const indexes = { cpi: new Map(), nbp: NBP_RATES };
const tos = { id: 't', type: 'TOS', name: 'TOS', purchaseDate: '2023-06-01', count: 10, firstYearRate: 6 };
const coi = { id: 'c', type: 'COI', name: 'COI', purchaseDate: '2025-03-10', count: 10, firstYearRate: 6, margin: 6 };
const rd = bonds => ({ portfolio: { holdings: [] }, transactions: [], cash: { PLN: 100 }, bonds });
const cashSum = r => r.transactions.reduce((s, x) => s + x.price, 0);

describe('redeemAmount', () => {
  it('w terminie: kapitał z odsetkami po podatku, także gdy wpisany kilka dni później', () => {
    const net = 1000 + 1000 * (1.06 ** 3 - 1) * 0.81;
    expect(redeemAmount(tos, indexes, '2026-06-01')).toBeCloseTo(net, 6);
    expect(redeemAmount(tos, indexes, '2026-06-20')).toBeCloseTo(net, 6);
  });
  it('przed terminem: wycena z opłatą', () => {
    expect(redeemAmount(tos, indexes, '2025-06-01')).toBeCloseTo(valueBond(tos, indexes, new Date('2025-06-01T00:00:00')).redeemTodayTotal, 6);
  });
});

describe('redeemBond', () => {
  it('całość: gotówka rośnie, obligacja warta zero, historia zostaje, zysk się zgadza', () => {
    const amount = redeemAmount(tos, indexes, '2026-06-01');
    const r = redeemBond(rd([tos]), 't', { count: 10, date: '2026-06-01', amount, book: true, note: 'Wykup' });
    expect(r.cash.PLN).toBeCloseTo(100 + amount, 1);
    expect(r.transactions[0]).toMatchObject({ type: 'CASH', kind: 'bond_redeem', note: 'Wykup' });
    const [b] = r.bonds;
    expect(valueBond(b, indexes, new Date('2026-05-31T12:00:00')).totalValue).toBeCloseTo(amount, 0);
    expect(valueBond(b, indexes, new Date('2026-06-01T12:00:00')).totalValue).toBe(0);
    expect(bondPayments(b, indexes, new Date('2026-01-01T00:00:00'))).toEqual([]);
    // Zysk po wykupie = to, co przyszło ponad koszt — nie znika i nie dubluje się.
    const o = outsideAt({ bonds: [b], indexes }, '2026-07-01');
    expect(o.value).toBe(0);
    expect(-o.capital).toBeCloseTo(amount - 1000, 1);
  });

  it('część: reszta zostaje otwarta', () => {
    const r = redeemBond(rd([tos]), 't', { count: 4, date: '2025-01-10', amount: 420, book: false });
    expect(r.cash).toBeUndefined();
    expect(r.bonds.map(b => [b.count, !!b.closed])).toEqual([[6, false], [4, true]]);
    expect(new Set(r.bonds.map(b => b.id)).size).toBe(2);
  });

  it('cofnięcie usuwa też wpis z gotówki', () => {
    const start = rd([tos]);
    const done = { ...start, ...redeemBond(start, 't', { count: 10, date: '2026-06-01', amount: 1150, book: true, note: '' }) };
    const back = reopenBond(done, 't');
    expect(back.cash.PLN).toBeCloseTo(100, 6);
    expect(back.transactions).toEqual([]);
    expect(back.bonds[0].closed).toBeUndefined();
    // wpis usunięty wcześniej ręcznie — wraca sama obligacja
    expect(reopenBond({ ...done, transactions: [] }, 't')).toEqual({ bonds: [tos] });
  });

  it('wykup COI w terminie: ostatnie odsetki w kwocie, bez podwójnego odjęcia', () => {
    const old = { ...coi, purchaseDate: '2022-03-10' };
    const amount = redeemAmount(old, indexes, '2026-03-10');
    expect(amount).toBeCloseTo(1000 + 60 * 0.81, 6);
    const o = outsideAt({ bonds: [{ ...old, closed: { date: '2026-03-15', amount } }], indexes }, '2026-04-01');
    expect(o.value - o.capital).toBeCloseTo(4 * 60 * 0.81, 6);
  });
});

describe('odsetki', () => {
  it('świeże do dopisania, stare nie; po dopisaniu cisza do następnych', () => {
    expect(pendingInterest([coi], indexes, '2026-03-09')).toEqual([]);
    const items = pendingInterest([coi, tos], indexes, '2026-03-12');
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ payments: [{ date: '2026-03-10' }], total: 48.6 });
    expect(pendingInterest([coi], indexes, '2026-06-01')).toEqual([]);           // starsze niż 45 dni
    const r = settleInterest(rd([coi, tos]), items, '2026-03-12', { book: true, note: b => b.name });
    expect(cashSum(r)).toBeCloseTo(48.6, 6);
    expect(r.cash.PLN).toBeCloseTo(148.6, 6);
    expect(r.transactions[0]).toMatchObject({ kind: 'interest', date: '2026-03-10', note: 'COI' });
    expect(pendingInterest(r.bonds, indexes, '2026-03-20')).toEqual([]);
    expect(pendingInterest(r.bonds, indexes, '2027-03-10')).toHaveLength(1);     // po roku znów, mimo że interestTo dawno
  });

  it('pominięte: bez wpisu w gotówce', () => {
    const r = settleInterest(rd([coi]), [{ bond: coi, payments: [{ date: '2026-03-10', amount: 5 }] }], '2026-03-12', { book: false });
    expect(r.transactions).toEqual([]);
    expect(r.bonds[0].interestTo).toBe('2026-03-12');
  });

  it('wykupiona w międzyczasie: tylko odsetki sprzed wykupu; brak wskaźników — nic', () => {
    const ror = { id: 'r', type: 'ROR', name: 'ROR', purchaseDate: '2026-01-05', count: 100, firstYearRate: 4, margin: 0, closed: { date: '2026-03-20', amount: 1 } };
    expect(pendingInterest([{ ...ror, interestTo: '2026-01-10' }], indexes, '2026-06-30')[0].payments.map(p => p.date)).toEqual(['2026-02-05', '2026-03-05']);
    expect(pendingInterest([ror], null, '2026-03-12')).toEqual([]);
  });
});
