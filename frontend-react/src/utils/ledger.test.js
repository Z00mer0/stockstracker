import { describe, it, expect } from 'vitest';
import { applyTransaction, revertTransaction, positionMismatches, cashAmount, baseSymbol, incompleteHistory } from './ledger.js';

const buy = (qty, price, extra = {}) => ({ id: 'b', type: 'BUY', symbol: 'CDR.WA', qty, price, currency: 'PLN', date: '2026-01-02', ...extra });
const sell = (qty, price, extra = {}) => ({ id: 's', type: 'SELL', symbol: 'CDR.WA', qty, price, currency: 'PLN', date: '2026-02-02', ...extra });

describe('applyTransaction', () => {
  it('BUY tworzy pozycję i zapisuje efekt', () => {
    const r = applyTransaction({ holdings: [], cash: {} }, buy(10, 100));
    expect(r.holdings).toMatchObject([{ symbol: 'CDR.WA', qty: 10, avgPrice: 100, currency: 'PLN' }]);
    expect(r.tx.effect).toEqual({ qty: 10 });
    expect(r.cash).toEqual({});
  });

  it('BUY dokłada do pozycji średnią ważoną i zdejmuje gotówkę, ale nie poniżej zera', () => {
    const state = { holdings: [{ symbol: 'CDR.WA', qty: 10, avgPrice: 100, currency: 'PLN' }], cash: { PLN: 1500 } };
    const r = applyTransaction(state, buy(10, 200), { cash: true });
    expect(r.holdings[0]).toMatchObject({ qty: 20, avgPrice: 150 });
    expect(r.cash.PLN).toBe(0);
    expect(r.tx.effect).toEqual({ qty: 10, cash: -1500 });
  });

  it('SELL zmniejsza pozycję, zapisuje koszt i dopisuje gotówkę', () => {
    const state = { holdings: [{ symbol: 'CDR.WA', qty: 10, avgPrice: 100, currency: 'PLN' }], cash: {} };
    const r = applyTransaction(state, sell(4, 150), { cash: true });
    expect(r.holdings[0].qty).toBe(6);
    expect(r.cash.PLN).toBe(600);
    expect(r.tx).toMatchObject({ costBasis: 100, effect: { qty: -4, cash: 600 } });
  });

  it('SELL całości usuwa pozycję; za dużo akcji to błąd', () => {
    const state = { holdings: [{ symbol: 'CDR.WA', qty: 10, avgPrice: 100, currency: 'PLN' }], cash: {} };
    expect(applyTransaction(state, sell(10, 150)).holdings).toEqual([]);
    expect(() => applyTransaction(state, sell(11, 150))).toThrow(/Za mało/);
  });

  it('waluta inna niż pozycji to błąd', () => {
    const state = { holdings: [{ symbol: 'CDR.WA', qty: 10, avgPrice: 100, currency: 'PLN' }], cash: {} };
    expect(() => applyTransaction(state, buy(1, 30, { currency: 'USD' }))).toThrow(/PLN/);
  });

  it('bez positions zmienia tylko gotówkę', () => {
    const r = applyTransaction({ holdings: [], cash: { PLN: 50 } }, buy(1, 20), { positions: false, cash: true });
    expect(r.holdings).toEqual([]);
    expect(r.cash.PLN).toBe(30);
  });

  it('DIV i CASH zmieniają gotówkę; CASH zawsze, ze znakiem', () => {
    const div = { type: 'DIV', symbol: 'PKO.WA', qty: 100, price: 2.5, currency: 'PLN' };
    expect(applyTransaction({ cash: {} }, div).cash).toEqual({});
    expect(applyTransaction({ cash: {} }, div, { cash: true }).cash).toEqual({ PLN: 250 });
    const out = { type: 'CASH', symbol: '', qty: null, price: -300, currency: 'USD' };
    const r = applyTransaction({ cash: { USD: 100 } }, out);
    expect(r.cash.USD).toBe(-200);
    expect(r.tx.effect).toEqual({ cash: -300 });
  });

  it('SPLIT mnoży ilość i dzieli średnią', () => {
    const state = { holdings: [{ symbol: 'NVDA', qty: 2, avgPrice: 1000, currency: 'USD' }] };
    const r = applyTransaction(state, { type: 'SPLIT', symbol: 'NVDA', ratio: 10, currency: 'USD' });
    expect(r.holdings[0]).toMatchObject({ qty: 20, avgPrice: 100 });
    expect(revertTransaction(r, r.tx).holdings[0]).toMatchObject({ qty: 2, avgPrice: 1000 });
  });
});

describe('applyTransaction — walidacja', () => {
  it('odrzuca kupno i sprzedaż z ilością ≤ 0 albo bez niej i z ujemną ceną', () => {
    const s = { holdings: [{ symbol: 'CDR.WA', qty: 5, avgPrice: 10, currency: 'PLN' }], cash: { PLN: 100 } };
    for (const tx of [buy(-3, 10), buy(0, 10), buy(null, 10), sell(-1, 10), buy(1, -10)]) {
      expect(() => applyTransaction(s, tx, { positions: true, cash: true })).toThrow();
    }
    // kupno za 0 (akcje bonusowe) dozwolone
    expect(applyTransaction(s, buy(1, 0)).holdings[0].qty).toBe(6);
  });
});

describe('revertTransaction', () => {
  it('cofnięcie BUY przywraca ilość, średnią i gotówkę', () => {
    const start = { holdings: [{ symbol: 'CDR.WA', qty: 10, avgPrice: 100, currency: 'PLN' }], cash: { PLN: 5000 } };
    const r = applyTransaction(start, buy(10, 200), { cash: true });
    const back = revertTransaction(r, r.tx);
    expect(back.holdings[0]).toMatchObject({ qty: 10, avgPrice: 100 });
    expect(back.cash.PLN).toBe(5000);
  });

  it('cofnięcie BUY, który otworzył pozycję, ją usuwa', () => {
    const r = applyTransaction({ holdings: [], cash: {} }, buy(5, 10));
    expect(revertTransaction(r, r.tx).holdings).toEqual([]);
  });

  it('cofnięcie SELL zamykającego pozycję odtwarza ją po koszcie', () => {
    const start = { holdings: [{ symbol: 'CDR.WA', qty: 10, avgPrice: 100, currency: 'PLN' }], cash: {} };
    const r = applyTransaction(start, sell(10, 150), { cash: true });
    const back = revertTransaction(r, r.tx);
    expect(back.holdings).toMatchObject([{ symbol: 'CDR.WA', qty: 10, avgPrice: 100 }]);
    expect(back.cash.PLN).toBe(0);
  });

  // Historia: wszystkie transakcje po kolei, każda przez applyTransaction.
  function play(txs, start = { holdings: [], cash: { PLN: 100000 } }) {
    let s = start;
    const done = [];
    for (const tx of txs) {
      s = applyTransaction(s, tx, { positions: true, cash: true });
      done.push(s.tx);
    }
    return { state: { holdings: s.holdings, cash: s.cash }, txs: done };
  }

  it('usunięcie starego zakupu nie kasuje akcji kupionych po sprzedaży', () => {
    // kupno 10 → sprzedaż 10 → kupno 5 po 70: dawniej pozycja znikała w całości.
    // Bez pierwszego kupna sprzedaż 10 nie ma pokrycia — usunięcie odrzucone.
    const { state, txs } = play([
      buy(10, 50, { id: 'b1', date: '2026-01-02' }),
      sell(10, 60, { id: 's1', date: '2026-02-02' }),
      buy(5, 70, { id: 'b2', date: '2026-03-02' }),
    ]);
    expect(() => revertTransaction(state, txs[0], txs)).toThrow(/sprzeda|sale/i);
    expect(state.holdings).toMatchObject([{ symbol: 'CDR.WA', qty: 5, avgPrice: 70 }]);
  });

  it('usunięcie zakupu po częściowej sprzedaży: ilość i średnia z historii', () => {
    // 10 po 50 + 5 po 70 → sprzedaż 5 → usunięcie kupna po 70 zostawia 5 po 50.
    // Dawniej średnią liczono od bieżącej pozycji: wychodziło 43,33.
    const { state, txs } = play([
      buy(10, 50, { id: 'b1', date: '2026-01-02' }),
      buy(5, 70, { id: 'b2', date: '2026-01-03' }),
      sell(5, 80, { id: 's1', date: '2026-01-04' }),
    ]);
    const back = revertTransaction(state, txs[1], txs);
    expect(back.holdings).toMatchObject([{ symbol: 'CDR.WA', qty: 5, avgPrice: 50 }]);
    expect(back.cash.PLN).toBe(state.cash.PLN + 350);
  });

  it('nie pozwala usunąć zakupu, którego wymaga późniejsza sprzedaż', () => {
    const { state, txs } = play([
      buy(10, 50, { id: 'b1', date: '2026-01-02' }),
      buy(10, 100, { id: 'b2', date: '2026-01-03' }),
      sell(15, 90, { id: 's1', date: '2026-01-04' }),
    ]);
    expect(() => revertTransaction(state, txs[1], txs)).toThrow(/sprzeda|sale/i);
  });

  it('usunięcie zakupu po splicie liczy ilość i średnią z historii', () => {
    const { state, txs } = play([
      buy(2, 1000, { id: 'b1', date: '2026-01-02' }),
      buy(2, 1200, { id: 'b2', date: '2026-01-03' }),
      { id: 'sp', type: 'SPLIT', symbol: 'CDR.WA', ratio: 10, currency: 'PLN', date: '2026-01-10' },
    ]);
    expect(state.holdings[0]).toMatchObject({ qty: 40, avgPrice: 110 });
    const back = revertTransaction(state, txs[1], txs);
    expect(back.holdings[0]).toMatchObject({ qty: 20, avgPrice: 100 });
  });

  it('pozycja rozjechana z historią (import stanu): dotychczasowe cofnięcie', () => {
    // 100 akcji z importu bez transakcji + kupno 10 w aplikacji
    const { state, txs } = play([buy(10, 200, { id: 'b1' })],
      { holdings: [{ symbol: 'CDR.WA', qty: 100, avgPrice: 100, currency: 'PLN' }], cash: { PLN: 5000 } });
    const back = revertTransaction(state, txs[0], txs);
    expect(back.holdings[0]).toMatchObject({ qty: 100, avgPrice: 100 });
  });

  it('transakcja bez effect niczego nie zmienia', () => {
    const state = { holdings: [{ symbol: 'X', qty: 1, avgPrice: 1 }], cash: { PLN: 1 } };
    expect(revertTransaction(state, buy(1, 1))).toEqual(state);
  });
});

describe('positionMismatches', () => {
  it('zgodne pozycje nie są zgłaszane, także przy innym sufiksie giełdy', () => {
    const txs = [buy(10, 100, { symbol: 'XTB.PL' }), sell(4, 120, { symbol: 'XTB.PL' })];
    expect(positionMismatches(txs, [{ symbol: 'XTB.WA', qty: 6, avgPrice: 100, currency: 'PLN' }])).toEqual([]);
  });

  it('zgłasza pozycję bez historii i historię bez pozycji', () => {
    const txs = [buy(10, 100)];
    const holdings = [{ symbol: 'AAPL', qty: 3, avgPrice: 180, currency: 'USD' }];
    expect(positionMismatches(txs, holdings)).toEqual([
      { symbol: 'AAPL', history: 0, portfolio: 3, avgPrice: 180, currency: 'USD' },
      { symbol: 'CDR.WA', history: 10, portfolio: 0, avgPrice: null, currency: 'PLN' },
    ]);
  });
});

describe('pomocnicze', () => {
  it('cashAmount i baseSymbol', () => {
    expect(cashAmount(buy(2, 10))).toBe(-20);
    expect(cashAmount({ type: 'DIVIDEND', qty: 10, price: 1 })).toBe(10);
    expect(baseSymbol('xtb.pl')).toBe('XTB');
  });
});

describe('incompleteHistory', () => {
  const tx = (type, symbol, qty, date) => ({ type, symbol, qty, price: 10, currency: 'PLN', date });
  it('sprzedaż bez zakupu i pozycja niezgodna z historią', () => {
    const bad = incompleteHistory(
      [tx('BUY', 'A.WA', 10, '2025-01-01'), tx('SELL', 'B.WA', 5, '2025-01-02'), tx('BUY', 'C.WA', 1, '2025-01-01')],
      [{ symbol: 'A.WA', qty: 10 }, { symbol: 'C.WA', qty: 4 }, { symbol: 'D', qty: 1 }]);
    expect([...bad].sort()).toEqual(['B', 'C', 'D']);
  });
});
