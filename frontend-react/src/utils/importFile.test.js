import { describe, expect, it } from 'vitest';
import { fileType, readImportFile, readSheetSources, readTableSource, readTextSources } from './importFile.js';
import { openingBuys, planImport } from './importApply.js';
import { dedupeBatch } from './brokerDedupe.js';
import { toCsv, transactionHeaders, transactionRows } from './exporters.js';
import pl from '../translations/pl.js';
import en from '../translations/en.js';

// Cały łańcuch jak w oknie importu: tekst → źródła → transakcje → portfel.
const rates = { USD: 4, EUR: 4.5, GBP: 5 };
function portfolio(sources, symbols = {}) {
  const read = sources.map(s => (s.kind === 'table' ? { ...s, ...readTableSource(s, symbols) } : s));
  const incoming = openingBuys(dedupeBatch(read.map(s => s.transactions ?? []))), lots = read.flatMap(s => s.lots ?? []);
  const plan = planImport({}, { incoming, lots, positionsOnly: lots.length > 0 && !incoming.length, rate: c => rates[c] ?? 1 });
  return { read, plan, pos: Object.fromEntries(plan.holdings.map(h => [h.symbol, [+h.qty.toFixed(6), +h.avgPrice.toFixed(4), h.currency]])), cash: Object.fromEntries(Object.entries(plan.cash).map(([c, v]) => [c, +v.toFixed(2)])) };
}
const text = (...lines) => readTextSources('plik.csv', lines.join('\n'), 'PLN');

describe('rozpoznawanie pliku', () => {
  it('po pierwszych bajtach, nie po nazwie', () => {
    const b = (...x) => new Uint8Array([...x, 0, 0]);
    expect([b(0x50, 0x4b, 3, 4), b(0xd0, 0xcf, 0x11, 0xe0), b(0x25, 0x50, 0x44, 0x46), b(0xff, 0xd8, 0xff), b(0x89, 0x50, 0x4e, 0x47), b(68, 97, 116, 97), new TextEncoder().encode('PKO.WA;10;50')].map(fileType)).toEqual(['xlsx', 'xls', 'pdf', 'image', 'image', 'text', 'text']);
  });
  it('stary .xls, śmieci i pusty plik: komunikat zamiast błędu', async () => {
    const read = async bytes => (await readImportFile(new File([bytes], 'x'), 'PLN'))[0];
    expect(await read(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 1]))).toMatchObject({ kind: 'error', error: 'bi_xls_unsupported' });
    expect(await read('')).toMatchObject({ kind: 'error', error: 'imp_no_data' });
    expect(await read('ala ma kota')).toMatchObject({ kind: 'error', error: 'imp_no_data' });
    expect(await read(new Uint8Array([0x50, 0x4b, 3, 4, 9, 9]))).toMatchObject({ kind: 'error', error: 'bi_read_failed' });
  });
});

describe('biura: od pliku do portfela', () => {
  it('XTB: historia gotówkowa z CSV', () => {
    const p = portfolio(text('ID;Type;Time;Symbol;Comment;Amount',
      '5;Stocks/ETF sale;02.04.2024 11:42:37;PKO.PL;CLOSE BUY 4/10 @ 60.00;240', '4;Withholding tax;01.04.2024 10:00:01;AAPL.US;AAPL.US USD WHT 15%;-1.5', '3;Dividend;01.04.2024 10:00:01;AAPL.US;AAPL.US USD 0.25/ SHR;10',
      '2;Stocks/ETF purchase;02.01.2024 10:21:47;PKO.PL;OPEN BUY 10 @ 50.00;-500', '1;Stocks/ETF purchase;02.01.2024 10:20:00;AAPL.US;OPEN BUY 2 @ 180.00;-1450', '0;Deposit;02.01.2024 09:00:00;;Wpłata;3000'));
    expect(p.pos).toEqual({ AAPL: [2, 180, 'USD'], 'PKO.WA': [6, 50, 'PLN'] });
    expect(p.cash).toEqual({ PLN: 3000 - 1450 - 500 + 8.5 + 240 });
  });

  it('XTB: arkusz z trzema zakładkami, także zakupy sprzed okresu eksportu', () => {
    const p = portfolio(readSheetSources('xtb.xlsx', [
      { name: 'Closed Positions', rows: [['Instrument', 'Ticker', 'Category', 'Type', 'Volume', 'Open time (UTC)', 'Open Price', 'Close time (UTC)', 'Close Price', 'Gross P/L'],
        ['Allegro', 'ALE.PL', 'STOCK', 'BUY', 10, '2023-03-01 10:00:00', 30, '2025-02-01 10:00:00', 35, 50]] },
      { name: 'Cash Operations', rows: [['Type', 'Instrument', 'Ticker', 'Category', 'Time', 'Amount', 'ID', 'Comment'],
        ['Stock sell', 'Allegro', 'ALE.PL', 'STOCK', '2025-02-01 10:00:00', 350, 3, 'CLOSE BUY ALE.PL 10 @ 35.00'],
        ['Stock purchase', 'PKO', 'PKO.PL', 'STOCK', '2025-01-15 10:00:00', -300, 2, 'OPEN BUY PKO.PL 5 @ 60.00'],
        ['Deposit', '', '', '', '2025-01-10 10:00:00', 1000, 1, 'Deposit']] },
      { name: 'Open Positions', rows: [['Product', 'Instrument/Position', 'Ticker', 'Type', 'Volume', 'Current price', 'Open price', 'Open time (UTC)'],
        ['My Trades', 'PKO', 'PKO.PL', '', 5, 70, 60, ''], ['My Trades', '11', 'PKO.PL', 'BUY', 5, 70, 60, '2025-01-15 10:00:00'],
        ['My Trades', '10', 'CDR.PL', 'BUY', 3, 250, 120, '2022-05-05 10:00:00']] },
    ], 'PLN'));
    expect(p.pos).toEqual({ 'CDR.WA': [3, 120, 'PLN'], 'PKO.WA': [5, 60, 'PLN'] });
    expect([p.cash, p.plan.short, p.plan.diffs]).toEqual([{ PLN: 1050 }, [], []]);
  });

  it('XTB: samo Open Positions', () => {
    const p = portfolio(readSheetSources('x.xlsx', [{ name: 'OPEN POSITION 28122026', rows: [['Position', 'Symbol', 'Type', 'Volume', 'Open time', 'Open price', 'Market price'], ['1', 'AAPL.US', 'BUY', 2, '05.01.2026 10:00', 200, 250], ['2', 'AAPL.US', 'BUY', 1, '05.03.2026 10:00', 230, 250]] }], 'PLN'));
    expect(p.pos).toEqual({ AAPL: [3, 210, 'USD'] });
    expect(p.plan.transactions.map(t => t.date)).toEqual(['2026-01-05', '2026-03-05']);
  });

  it('mBank: nazwy spółek, dane rachunku nad tabelą', () => {
    const p = portfolio(text('mBank S.A.;', 'Rachunek;123;', 'Czas transakcji;Papier;Giełda;K/S;Liczba;Kurs;Waluta;Prowizja;Waluta;Wartość;Waluta;',
      '05.03.2026 10:12:33;CDPROJEKT;WWA-GPW;K;5;250,40;PLN;4,88;PLN;1 252,00;PLN;', '06.03.2026 10:12:33;PKOBP;WWA-GPW;K;10;1 060,50;PLN;5,00;PLN;10 605,00;PLN;', '09.03.2026 10:12:33;PKOBP;WWA-GPW;S;4;1 100,00;PLN;5,00;PLN;4 400,00;PLN;'));
    expect(p.pos).toEqual({ 'CDR.WA': [5, 251.376, 'PLN'], 'PKO.WA': [6, 1061, 'PLN'] });
    expect(p.cash).toEqual({ PLN: 4395 });
  });

  it('Bossa: kupno i sprzedaż w kolumnie bez nazwy, najnowsze na górze', () => {
    const p = portfolio(text('data;papier;ISIN;ilość;-;cena;wartość;prowizja;wartość po prowizji;waluta',
      '10.03.2026;PKNORLEN;PLPKN0000018;5;S;70,00;350,00;3,00;347,00;PLN', '10.02.2026;PKNORLEN;PLPKN0000018;12;K;60,00;720,00;3,00;723,00;PLN'));
    expect([p.pos, p.cash, p.plan.short]).toEqual([{ 'PKN.WA': [7, 60.25, 'PLN'] }, { PLN: 347 }, []]);
  });

  it('DEGIRO: ticker z wyszukiwarki, opłata w euro', () => {
    const p = portfolio(text('Date,Time,Product,ISIN,Reference,Venue,Quantity,Price,,Local value,,Value,,Exchange rate,Transaction and/or third,,Total,,Order ID',
      '10-03-2026,15:31,APPLE INC,US0378331005,NDQ,XNAS,4,200.00,USD,-800.00,USD,-740.00,EUR,1.0811,-1.00,EUR,-741.00,EUR,abc'), { US0378331005: 'AAPL' });
    expect(p.pos).toEqual({ AAPL: [4, 200.27, 'USD'] });
  });

  it('Trading 212: dokładna kwota w złotych z kolumny Total', () => {
    const p = portfolio(text('Action,Time,ISIN,Ticker,Name,No. of shares,Price / share,Currency (Price / share),Exchange rate,Total,Currency (Total)',
      'Deposit,2026-01-02 09:00:00,,,,,,,,5000.00,PLN', 'Market buy,2026-01-03 15:31:12,US0378331005,AAPL,Apple,2.5,185.20,USD,4.01,1856.70,PLN', 'Market sell,2026-03-01 16:00:00,US0378331005,AAPL,Apple,1,200.00,USD,4.0,798.50,PLN'));
    expect([p.pos, p.cash]).toEqual([{ AAPL: [1.5, 185.2, 'USD'] }, { PLN: 5000 - 1856.7 + 798.5 }]);
  });

  it('Revolut: wpłata w dolarach', () => {
    const p = portfolio(text('Date,Ticker,Type,Quantity,Price per share,Total Amount,Currency,FX Rate',
      '2026-01-05T14:32:10.123Z,,CASH TOP-UP,,,USD 1000,USD,1.0', '2026-01-05T14:35:00.000Z,MSFT,BUY - MARKET,2,USD 410.50,USD 821,USD,1.0', '2026-02-20T10:00:00.000Z,MSFT,DIVIDEND,,,USD 1.49,USD,1.0'));
    expect([p.pos, p.cash]).toEqual([{ MSFT: [2, 410.5, 'USD'] }, { USD: 180.49 }]);
  });

  it('Interactive Brokers: kupno w dolarach z wpłaty w złotych', () => {
    const p = portfolio(text('Trades,Header,DataDiscriminator,Asset Category,Currency,Symbol,Date/Time,Quantity,T. Price,C. Price,Proceeds,Comm/Fee', 'Trades,Data,Order,Stocks,USD,AAPL,"2026-03-05, 10:00:00",10,150,151,-1500,-1',
      'Deposits & Withdrawals,Header,Currency,Settle Date,Description,Amount', 'Deposits & Withdrawals,Data,PLN,2026-03-01,Electronic Fund Transfer,10000'));
    expect([p.pos, p.cash]).toEqual([{ AAPL: [10, 150.1, 'USD'] }, { PLN: 10000 - 1501 * 4 }]);
  });
});

describe('własne tabele', () => {
  it('ticker z GPW bez „.WA” i zapis XTB; handel w dolarach bez zmian', () => {
    const p = portfolio(text('Data;Typ;Symbol;Ilość;Cena;Waluta', '2026-01-05;Kupno;PKO;10;50;PLN', '2026-01-06;Kupno;CDR.PL;1;200;PLN', '2026-01-06;Kupno;AAPL;1;200;USD', '2026-02-06;Dywidenda;AAPL;;5;PLN'));
    expect(Object.keys(p.pos)).toEqual(['PKO.WA', 'CDR.WA', 'AAPL']);
    expect(p.plan.transactions.at(-1).symbol).toBe('AAPL');       // dywidenda w złotych od spółki z USA
  });

  it('bez nagłówka: symbol, ilość, cena, waluta, data (wklejone z arkusza tabulatorem albo ze średnikiem)', () => {
    for (const sep of ['\t', ';']) {
      const p = portfolio(text(['PKO.WA', '100', '31,20', 'PLN', '01.03.2024'].join(sep), ['AAPL', '10', '185,50', 'USD', '2024-05-20'].join(sep)));
      expect(p.pos).toEqual({ 'PKO.WA': [100, 31.2, 'PLN'], AAPL: [10, 185.5, 'USD'] });
      expect(p.plan.transactions.map(t => t.date)).toEqual(['2024-03-01', '2024-05-20']);
    }
  });

  it('lista pozycji: średnia cena zakupu, a nie bieżący kurs; dzisiejsza data', () => {
    const p = portfolio(text('Symbol;Ilość;Śr. zakup;Waluta;Cena;Wartość PLN', 'PKO.WA;10;50,5;PLN;62;620', 'AAPL;2;150;USD;200;1600'));
    expect(p.pos).toEqual({ 'PKO.WA': [10, 50.5, 'PLN'], AAPL: [2, 150, 'USD'] });
    expect(p.plan.transactions[0].date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('wiersz podsumowania i bez daty pominięty, reszta wchodzi', () => {
    const [s] = text('Data;Typ;Symbol;Ilość;Cena', '2026-01-05;Kupno;PKO.WA;10;50', 'Razem;;;10;500', ';Kupno;PZU.WA;1;50');
    const r = readTableSource(s, {});
    expect([r.transactions.map(t => t.symbol), r.skippedCount]).toEqual([['PKO.WA'], 2]);
  });

  it('Excel: daty jako liczby dni, tabela w drugim arkuszu', () => {
    const p = portfolio(readSheetSources('moje.xlsx', [{ name: 'Opis', rows: [['Mój portfel'], ['od 2024']] }, { name: 'Transakcje', rows: [['Data', 'Typ', 'Symbol', 'Ilość', 'Cena', 'Waluta'], [45352, 'Kupno', 'PKO.WA', 10, 50.5, 'PLN'], ['2024-03-05', 'Kupno', 'PZU.WA', 5, 48, 'PLN']] }], 'PLN'));
    expect(p.plan.transactions.map(t => [t.date, t.symbol, t.qty])).toEqual([['2024-03-01', 'PKO.WA', 10], ['2024-03-05', 'PZU.WA', 5]]);
  });

  for (const [lang, dict] of [['pl', pl], ['en', en]]) {
    it(`eksport z tej aplikacji wraca jako ten sam portfel (${lang})`, () => {
      const txs = [
        { id: '1', type: 'CASH', symbol: '', qty: null, price: 9000, currency: 'PLN', date: '2024-01-02', note: '' }, { id: '2', type: 'BUY', symbol: 'AAPL', qty: 1.5, price: 180.25, currency: 'USD', date: '2024-01-03', note: 'a, "b"', fee: 1 },
        { id: '3', type: 'BUY', symbol: 'BTC-USD', qty: 0.01, price: 60000, currency: 'USD', date: '2024-02-03', note: '' }, { id: '4', type: 'SELL', symbol: 'AAPL', qty: 0.5, price: 200, currency: 'USD', date: '2024-03-03', note: '' },
        { id: '5', type: 'DIV', symbol: 'AAPL', qty: null, price: 12, currency: 'PLN', date: '2024-04-03', note: '', tax: 1.8 },
      ];
      const p = portfolio(readTextSources('t.csv', '\uFEFF' + toCsv(transactionHeaders(k => dict[k]), transactionRows(txs)), 'PLN'));
      const direct = planImport({}, { incoming: txs, rate: c => rates[c] ?? 1 });
      expect(p.plan.holdings.map(h => [h.symbol, h.qty, h.avgPrice])).toEqual(direct.holdings.map(h => [h.symbol, h.qty, h.avgPrice]));
      expect(p.plan.cash).toEqual(direct.cash);
    });
  }

  it('dwa pliki z zachodzącymi okresami: wspólne transakcje raz', () => {
    const h = 'Data;Typ;Symbol;Ilość;Cena;Waluta', a = '2026-01-05;Kupno;PKO.WA;10;50;PLN', b = '2026-02-05;Kupno;PKO.WA;10;55;PLN', c = '2026-03-05;Kupno;PKO.WA;10;60;PLN';
    expect(portfolio([...text(h, a, b), ...text(h, b, c)]).pos).toEqual({ 'PKO.WA': [30, 55, 'PLN'] });
  });
});
