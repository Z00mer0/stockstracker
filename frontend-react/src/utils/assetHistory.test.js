import { describe, expect, it } from 'vitest';
import { assetAt, historyOf, recordValue } from './assetHistory.js';

const pension = (own, employer = 0) => ({ own, employer, state: 0 });

describe('recordValue', () => {
  const flat = { value: 500, updatedAt: '2026-01-10', category: 'real_estate' };

  it('nowa wartość dopisuje się do poprzedniej, także ze starego wpisu bez historii', () => {
    expect(recordValue(flat, { value: 550, date: '2026-06-01' })).toEqual({ value: 550, pension: undefined, history: [{ date: '2026-01-10', value: 500 }, { date: '2026-06-01', value: 550 }] });
  });
  it('dawna wartość uzupełnia historię i nie zmienia obecnej', () => {
    const r = recordValue(flat, { value: 400, date: '2024-01-01' });
    expect(r.value).toBe(500);
    expect(r.history.map(h => h.value)).toEqual([400, 500]);
  });
  it('ta sama wartość nie dodaje punktu, poprawka z tego samego dnia zastępuje', () => {
    expect(recordValue(flat, { value: 500, date: '2026-06-01' }).history).toHaveLength(1);
    expect(recordValue(flat, { value: 510, date: '2026-01-10' })).toMatchObject({ value: 510, history: [{ date: '2026-01-10', value: 510 }] });
  });
  it('nowe aktywo; PPK z sumą wpłat', () => {
    expect(recordValue({}, { value: 100, pension: pension(60, 30), date: '2026-01-01' }).history).toEqual([{ date: '2026-01-01', value: 100, paid: 90 }]);
    expect(historyOf({ value: 5 })).toEqual([]);
  });
});

describe('assetAt', () => {
  const h = [{ date: '2026-01-01', value: 100 }, { date: '2026-01-11', value: 200 }];

  it('po linii prostej między wpisami; przed pierwszym — nieznana', () => {
    const a = { category: 'metals', value: 200, history: h };
    expect(assetAt(a, '2026-01-06')).toEqual({ value: 150, capital: 100, fixed: false });
    expect(assetAt(a, '2026-02-01')).toEqual({ value: 200, capital: 100, fixed: false });
    expect(assetAt(a, '2025-12-31')).toEqual({ value: 100, capital: 100, fixed: true });
    expect(assetAt({ value: 70 }, '2026-01-01')).toEqual({ value: 70, capital: 70, fixed: true });
  });
  it('konto: zmiana to wpłata; PPK: zysk ponad wpłaty', () => {
    expect(assetAt({ category: 'savings', value: 200, history: h }, '2026-01-20').capital).toBe(200);
    const ppk = { category: 'ppk', value: 200, history: [{ ...h[0], paid: 80 }, { ...h[1], paid: 140 }] };
    expect(assetAt(ppk, '2026-01-11')).toEqual({ value: 200, capital: 160, fixed: false });
  });
});
