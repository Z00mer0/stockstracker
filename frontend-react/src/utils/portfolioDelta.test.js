import { describe, expect, it } from 'vitest';
import { buildDelta } from './portfolioDelta.js';

const a = { id: 'a', price: 1 }, b = { id: 'b', price: 2 };
const base = { _delta: true, _version: 3, _txTag: 'x', portfolio: { holdings: [] }, transactions: [a, b], cash: { PLN: 1 }, snapshots: { d: 1 } };

describe('buildDelta', () => {
  it('zmiana gotówki: sama gotówka, bez transakcji i historii', () => {
    expect(buildDelta(base, { ...base, cash: { PLN: 5 } })).toEqual({ _changes: true, keep: ['portfolio', 'transactions', 'snapshots'], cash: { PLN: 5 } });
  });
  it('transakcje: dodana, zmieniona i usunięta', () => {
    const c = { id: 'c' }, a2 = { ...a, price: 9 };
    expect(buildDelta(base, { ...base, transactions: [c, a2] })).toEqual({ _changes: true, keep: ['portfolio', 'cash', 'snapshots'], txSet: [c, a2], txDel: ['b'] });
  });
  it('całość, gdy serwer nie zna zmian albo brakuje id', () => {
    expect(buildDelta({ ...base, _delta: undefined }, base)).toBeNull();
    expect(buildDelta(null, base)).toBeNull();
    expect(buildDelta(base, { ...base, transactions: [a, { price: 1 }] })).toBeNull();
    expect(buildDelta(base, { ...base, transactions: [a, { ...a }] })).toBeNull();
  });
});
