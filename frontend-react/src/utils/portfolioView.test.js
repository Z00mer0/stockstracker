import { describe, it, expect } from 'vitest';
import { currencyOf, isAggregateView, groupIdOf, dataUrlFor, livePosition } from './portfolioView.js';

describe('portfolioView', () => {
  const groups = [{ id: 'g1', name: 'Emerytura', portfolioIds: ['a'.repeat(24), 'b'.repeat(24)] }];
  it('widok zbiorczy: „Wszystkie” i grupy', () => {
    expect(isAggregateView('all')).toBe(true);
    expect(isAggregateView('group:g1')).toBe(true);
    expect(isAggregateView('a'.repeat(24))).toBe(false);
    expect(groupIdOf('group:g1')).toBe('g1');
  });
  it('otwarte okno dostaje bieżącą pozycję z tego samego portfela', () => {
    const list = [{ symbol: 'A', _portfolioId: '1', plPLN: 5 }, { symbol: 'A', _portfolioId: '2', plPLN: 7 }];
    expect(livePosition({ symbol: 'A', _portfolioId: '2', plPLN: null }, list).plPLN).toBe(7);
    expect(livePosition({ symbol: 'B' }, list)).toEqual({ symbol: 'B' });
  });
  it('adres danych', () => {
    expect(dataUrlFor('all')).toBe('/api/portfolios/all/data');
    expect(dataUrlFor('group:g1', groups)).toBe(`/api/portfolios/all/data?ids=${'a'.repeat(24)},${'b'.repeat(24)}`);
    expect(dataUrlFor('x1')).toBe('/api/portfolios/x1/data');
  });
  it('waluta: portfela, a w widoku zbiorczym wspólna albo złoty', () => {
    const list = [{ id: 'a'.repeat(24), currency: 'USD' }, { id: 'b'.repeat(24), currency: 'USD' }, { id: 'c', currency: 'PLN' }];
    expect([currencyOf('c', list), currencyOf('a'.repeat(24), list), currencyOf('all', list), currencyOf('group:g1', list, groups)]).toEqual(['PLN', 'USD', 'PLN', 'USD']);
    expect(currencyOf('all', list.slice(0, 2))).toBe('USD');
    expect(currencyOf('all', [])).toBe('PLN');
  });
});
