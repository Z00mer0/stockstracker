import { describe, it, expect } from 'vitest';
import { movesToday, parseBigMoves } from './bigMovesLink.js';

describe('parseBigMoves', () => {
  it('rozdziela wzrosty i spadki, od największego ruchu', () => {
    expect(parseBigMoves('?d=2026-11-06&m=XTB.WA:5.18,TMDX:19.65,AMD:-7.20,INTC:-8.80')).toEqual({
      date: '2026-11-06',
      up: [{ symbol: 'TMDX', pct: 19.65 }, { symbol: 'XTB.WA', pct: 5.18 }],
      down: [{ symbol: 'INTC', pct: -8.8 }, { symbol: 'AMD', pct: -7.2 }],
    });
  });

  it('pomija zepsute wpisy i złą datę', () => {
    expect(parseBigMoves('?d=jutro&m=,AAPL,:5,BRK.B:x,MSFT:6')).toEqual({ date: null, up: [{ symbol: 'MSFT', pct: 6 }], down: [] });
  });
});

describe('movesToday', () => {
  const row = (symbol, dailyChg) => ({ symbol, dailyChg });
  it('ruchy od progu, bez spółek bez dzisiejszego notowania i bez powtórek', () => {
    expect(movesToday([row('A', 6), row('A', 6), row('B', -5), row('C', 4.9), row('D', null), row('E', 12)], 5))
      .toEqual({ up: [{ symbol: 'E', pct: 12 }, { symbol: 'A', pct: 6 }], down: [{ symbol: 'B', pct: -5 }], big: true, any: true });
  });
  it('bez ruchu od progu: największe zmiany dnia', () => {
    expect(movesToday([row('A', 1), row('B', -2), row('C', 3), row('D', 0)], 5, 1)).toEqual({ up: [{ symbol: 'C', pct: 3 }], down: [{ symbol: 'B', pct: -2 }], big: false, any: true });
  });
  it('brak dzisiejszych notowań', () => expect(movesToday([row('A', null)], 5)).toEqual({ up: [], down: [], big: false, any: false }));
});
