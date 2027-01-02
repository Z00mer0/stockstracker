import { describe, it, expect } from 'vitest';
import { groupDividends, normalizeType, last30Totals } from './transactions.js';
import { parseTransactionsCsv } from './transactionsCsv.js';
import { toCsv, transactionHeaders, transactionRows } from './exporters.js';
import pl from '../translations/pl.js';
import en from '../translations/en.js';

describe('toCsv', () => {
  it('opis udający formułę jest zwykłym tekstem, a liczby zostają liczbami', () => {
    expect(toCsv(['a'], [['=HYPERLINK("http://x")'], ['@SUM(1)'], [-5.2], ['-5.2'], ['zwykły']])).toBe('"a"\n"\'=HYPERLINK(""http://x"")"\n"\'@SUM(1)"\n"-5.2"\n"-5.2"\n"zwykły"');
  });
});

describe('groupDividends', () => {
  const D = (symbol, date, price, extra) => ({ type: 'DIV', symbol, date, qty: null, price, currency: 'USD', ...extra });
  const fx = { PLN: 1, USD: 4, EUR: 5 };

  it('suma, podatek i liczba wypłat na spółkę, od największej; wypłaty od najnowszej', () => {
    const g = groupDividends([D('NVDA', '2026-03-01', 1.5, { tax: 0.225 }), D('ORCL', '2026-10-23', 8.05), D('NVDA', '2026-12-23', 1.65)], fx, 'PLN');
    expect(g.map(x => [x.symbol, x.rows.length, x.currency])).toEqual([['ORCL', 1, 'USD'], ['NVDA', 2, 'USD']]);
    expect(g[1].gross).toBeCloseTo(3.15, 6);
    expect(g[1].net).toBeCloseTo(2.925, 6);
    expect(g[1].value).toBeCloseTo(12.6, 6);
    expect(g[1].rows[0].date).toBe('2026-12-23');
  });

  it('wypłaty jednej spółki w różnych walutach: suma w walucie wyświetlania', () => {
    const [g] = groupDividends([D('X', '2026-01-01', 10), D('X', '2026-02-01', 2, { qty: 4, currency: 'EUR' })], fx, 'PLN');
    expect([g.currency, g.gross, g.value]).toEqual([null, 80, 80]);
  });
});

describe('normalizeType', () => {
  it('DIVIDEND i małe litery sprowadza do jednej postaci', () => {
    expect(normalizeType('DIVIDEND')).toBe('DIV');
    expect(normalizeType('div')).toBe('DIV');
    expect(normalizeType('buy')).toBe('BUY');
    expect(normalizeType(undefined)).toBe('');
  });
});

describe('last30Totals', () => {
  const now = new Date('2026-09-27T12:00:00Z');
  const fx = { PLN: 1, USD: 4, EUR: 4.3 };
  it('przelicza waluty na walutę wyświetlania', () => {
    const txs = [
      { type: 'BUY', qty: 6, price: 185, currency: 'USD', date: '2026-09-20' },
      { type: 'BUY', qty: 10, price: 50, currency: 'PLN', date: '2026-09-21' },
    ];
    expect(last30Totals(txs, fx, 'PLN', now).buy).toBeCloseTo(6 * 185 * 4 + 500);
    expect(last30Totals(txs, fx, 'USD', now).buy).toBeCloseTo(1110 + 125);
  });
  it('liczy DIVIDEND jako dywidendę, CASH bez ilości, pomija starsze niż 30 dni', () => {
    const txs = [
      { type: 'DIVIDEND', qty: 100, price: 2, currency: 'PLN', date: '2026-09-10' },
      { type: 'CASH', qty: null, price: 1000, currency: 'PLN', date: '2026-09-11' },
      { type: 'SELL', qty: 1, price: 999, currency: 'PLN', date: '2026-07-01' },
    ];
    expect(last30Totals(txs, fx, 'PLN', now)).toEqual({ buy: 0, sell: 0, div: 200, cash: 1000 });
  });
});

describe('parseTransactionsCsv', () => {
  const id = () => 'x';
  it('średnik, BOM, cudzysłowy z przecinkiem w środku', () => {
    const text = '\uFEFFData;Typ;Symbol;Ilość;Cena;Waluta;Uwaga\n2026-01-02;buy;cdr.wa;5;132,5;PLN;"a; b"';
    const { valid } = parseTransactionsCsv(text, id);
    expect(valid[0]).toMatchObject({ date: '2026-01-02', type: 'BUY', symbol: 'CDR.WA', qty: 5, currency: 'PLN', note: 'a; b' });
  });
  it('pomija wiersze bez symbolu albo ceny i je liczy', () => {
    const text = 'Symbol,Price\nAAPL,185\n,10\nMSFT,abc';
    expect(parseTransactionsCsv(text, id)).toMatchObject({ skippedCount: 2, valid: [{ symbol: 'AAPL', price: 185, currency: 'USD' }] });
  });
  it('brak waluty i typu → PLN i BUY; pusta ilość → null', () => {
    const { valid } = parseTransactionsCsv('Symbol,Qty,Price\nPKO.WA,,52.3', id);
    expect(valid[0]).toMatchObject({ type: 'BUY', currency: 'PLN', qty: null });
  });
  it('za mało wierszy → pusto', () => {
    expect(parseTransactionsCsv('Symbol,Price', id)).toEqual({ valid: [], skippedCount: 0, skippedTypes: [], unresolved: [] });
  });

  // Najważniejsze: to, co eksportujemy, wraca w całości — w obu językach.
  for (const [lang, dict] of [['pl', pl], ['en', en]]) {
    it(`eksport → import zachowuje dane (${lang})`, () => {
      const t = k => dict[k];
      const txs = [
        { date: '2026-03-30', type: 'BUY', symbol: 'ALE.WA', qty: 120, price: 33.4, currency: 'PLN', note: 'Pierwszy zakup, "okazja"' },
        { date: '2026-07-28', type: 'DIV', symbol: 'AAPL', qty: 6, price: 0.25, currency: 'USD', note: '' },
        { date: '2025-11-30', type: 'CASH', symbol: 'PLN', qty: null, price: 30000, currency: 'PLN', note: 'Wpłata' },
        { date: '2025-11-29', type: 'CASH', symbol: '', qty: null, price: 500, currency: 'PLN', note: 'Wpłata bez symbolu' },
      ];
      const csv = toCsv(transactionHeaders(t), transactionRows(txs));
      const { valid, skippedCount } = parseTransactionsCsv(csv, id);
      expect(skippedCount).toBe(0);
      expect(valid.map(({ id: _id, ...rest }) => rest)).toEqual(txs);
    });
    // Odsetki bez rodzaju wróciłyby jako wpłata, CFD jako akcje, a NVDA kupiona za złotówki jako NVDA.WA.
    it(`eksport → import: odsetki, CFD, podział akcji i kwota z konta (${lang})`, () => {
      const txs = [
        { date: '2026-01-10', type: 'CASH', symbol: '', qty: null, price: 12.5, currency: 'PLN', note: '', kind: 'interest' },
        { date: '2026-01-11', type: 'BUY', symbol: 'NVDA', qty: 2, price: 7.1, currency: 'PLN', note: '', kind: 'cfd', fromClosedPosition: true },
        { date: '2026-01-12', type: 'SELL', symbol: 'NVDA', qty: 2, price: 6.9, currency: 'PLN', note: '', kind: 'cfd', overridePL: -120.4, fromClosedPosition: true },
        { date: '2026-01-13', type: 'BUY', symbol: 'AAPL', qty: 3, price: 100, currency: 'USD', note: '', cashAmount: -1205.5, cashCurrency: 'PLN', position: '55' },
        { date: '2026-01-14', type: 'SPLIT', symbol: 'AAPL', qty: null, price: null, currency: 'USD', note: '', ratio: 4 },
      ];
      const { valid, skippedCount } = parseTransactionsCsv(toCsv(transactionHeaders(k => dict[k]), transactionRows(txs)), id);
      expect(skippedCount).toBe(0);
      expect(valid.map(({ id: _id, ...rest }) => rest)).toEqual(txs);
    });
  }
});
