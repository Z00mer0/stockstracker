import { planImport } from './importApply.js';
import { describe, it, expect } from 'vitest';
import { decodeCsv, pickSymbol, venueSuffix } from './csvBrokers.js';
import { readCsv, guessMapping, rowsToTransactions, parseTransactionsCsv, parseNumber, parseDate, mapType } from './transactionsCsv.js';

const id = () => 'x';
const strip = list => list.map(({ id: _id, ...rest }) => rest);

describe('parseNumber', () => {
  it('formaty polskie, angielskie i z walutą', () => {
    expect(parseNumber('1 234,56')).toBe(1234.56);
    expect(parseNumber('1,234.56')).toBe(1234.56);
    expect(parseNumber('1.234,56')).toBe(1234.56);
    expect(parseNumber('$12.30')).toBe(12.3);
    expect(parseNumber('USD 12.30')).toBe(12.3);
    expect(parseNumber('-5')).toBe(-5);
    expect(parseNumber('132,5')).toBe(132.5);
    expect(parseNumber('−5')).toBe(-5);
    expect(parseNumber('(1,250.00)')).toBe(-1250);
    expect(parseNumber('1,234,567')).toBe(1234567);
    expect(parseNumber('1.234.567')).toBe(1234567);
    expect(parseNumber('')).toBeNaN();
    expect(parseNumber('abc')).toBeNaN();
  });
});

describe('parseDate', () => {
  it('ISO, z czasem, dzień-miesiąc i miesiąc-dzień, gdy inaczej się nie da', () => {
    expect(parseDate('2026-10-17')).toBe('2026-10-17');
    expect(parseDate('2026-10-17 14:30:00')).toBe('2026-10-17');
    expect(parseDate('2026-10-17T14:30:00.123Z')).toBe('2026-10-17');
    expect(parseDate('17.10.2026')).toBe('2026-10-17');
    expect(parseDate('7/3/2026')).toBe('2026-03-07');
    expect(parseDate('10/17/2026')).toBe('2026-10-17');
    expect(parseDate('wczoraj')).toBe('');
  });
});

describe('mapType', () => {
  it('opisy operacji z różnych biur', () => {
    expect(mapType('Market buy')).toBe('BUY');
    expect(mapType('BUY - MARKET')).toBe('BUY');
    expect(mapType('Kupno')).toBe('BUY');
    expect(mapType('K')).toBe('BUY');
    expect(mapType('Limit sell')).toBe('SELL');
    expect(mapType('Sprzedaż')).toBe('SELL');
    expect(mapType('Dividend (Ordinary)')).toBe('DIV');
    expect(mapType('Dywidenda')).toBe('DIV');
    expect(mapType('Deposit')).toBe('CASH_IN');
    expect(mapType('CASH TOP-UP')).toBe('CASH_IN');
    expect(mapType('Wypłata')).toBe('CASH_OUT');
    expect(mapType('CASH WITHDRAWAL')).toBe('CASH_OUT');
    expect(mapType('CUSTODY FEE')).toBe('FEE');
    expect(mapType('Interest on cash')).toBe('INTEREST');
    expect(mapType('Currency conversion')).toBeNull();
    expect(mapType('')).toBe('BUY');
  });
});

describe('import z wyciągów', () => {
  it('układ Trading 212', () => {
    const csv = [
      'Action,Time,ISIN,Ticker,Name,No. of shares,Price / share,Currency (Price / share),Exchange rate,Total,Currency (Total),Withholding tax,Currency (Withholding tax),Charge amount,Notes,ID',
      'Deposit,2026-01-02 09:00:00,,,,,,,,5000.00,PLN,,,,,d1',
      'Market buy,2026-01-03 15:31:12,US0378331005,AAPL,Apple,2.5,185.20,USD,4.01,1856.70,PLN,,,1.20,,o1',
      'Market buy,2026-01-04 09:05:00,PLCDPRO00015,CDR,CD Projekt,10,132.50,PLN,1,1325.00,PLN,,,,,o2',
      'Dividend (Ordinary),2026-02-15 10:00:00,US0378331005,AAPL,Apple,2.5,0.25,USD,4.0,2.13,PLN,0.09,USD,,,v1',
      'Market sell,2026-03-01 16:00:00,US0378331005,AAPL,Apple,1,200.00,USD,4.0,800,PLN,,,,,o3',
      'Withdrawal,2026-03-02 10:00:00,,,,,,,,-300.00,PLN,,,,,w1',
      'Interest on cash,2026-03-31 10:00:00,,,,,,,,1.10,PLN,,,,,i1',
    ].join('\n');
    const { valid, skippedCount } = parseTransactionsCsv(csv, id);
    expect(skippedCount).toBe(0);
    expect(strip(valid)).toEqual([
      { date: '2026-01-02', type: 'CASH', symbol: '', qty: null, price: 5000, currency: 'PLN', note: '' },
      { date: '2026-01-03', type: 'BUY', symbol: 'AAPL', qty: 2.5, price: 185.2, currency: 'USD', note: '', fee: 1.2, cashAmount: -1856.7, cashCurrency: 'PLN' },
      { date: '2026-01-04', type: 'BUY', symbol: 'CDR.WA', qty: 10, price: 132.5, currency: 'PLN', note: '' },
      // 2,13 zł na konto: brutto 0,625 $ i 0,09 $ podatku po tym samym kursie
      { date: '2026-02-15', type: 'DIV', symbol: 'AAPL', qty: 2.5, price: expect.closeTo(0.99533, 4), currency: 'PLN', note: '', tax: expect.closeTo(0.35832, 4) },
      { date: '2026-03-01', type: 'SELL', symbol: 'AAPL', qty: 1, price: 200, currency: 'USD', note: '', cashAmount: 800, cashCurrency: 'PLN' },
      { date: '2026-03-02', type: 'CASH', symbol: '', qty: null, price: -300, currency: 'PLN', note: '' },
      { date: '2026-03-31', type: 'CASH', kind: 'interest', symbol: '', qty: null, price: 1.1, currency: 'PLN', note: 'Interest on cash' },
    ]);
  });

  it('układ Revolut', () => {
    const csv = [
      'Date,Ticker,Type,Quantity,Price per share,Total Amount,Currency,FX Rate',
      '2026-01-05T14:32:10.123Z,,CASH TOP-UP,,,USD 1000,USD,1.0',
      '2026-01-05T14:35:00.000Z,MSFT,BUY - MARKET,2,USD 410.50,USD 821,USD,1.0',
      '2026-02-20T10:00:00.000Z,MSFT,DIVIDEND,,,USD 1.49,USD,1.0',
      '2026-02-28T10:00:00.000Z,,CUSTODY FEE,,,USD -0.12,USD,1.0',
    ].join('\n');
    const { valid, skippedCount } = parseTransactionsCsv(csv, id);
    expect(skippedCount).toBe(0);
    expect(strip(valid)).toEqual([
      { date: '2026-01-05', type: 'CASH', symbol: '', qty: null, price: 1000, currency: 'USD', note: '' },
      { date: '2026-01-05', type: 'BUY', symbol: 'MSFT', qty: 2, price: 410.5, currency: 'USD', note: '' },
      { date: '2026-02-20', type: 'DIV', symbol: 'MSFT', qty: null, price: 1.49, currency: 'USD', note: '' },
      { date: '2026-02-28', type: 'CASH', kind: 'fee', symbol: '', qty: null, price: -0.12, currency: 'USD', note: 'CUSTODY FEE' },
    ]);
  });

  it('opłaty bez minusa schodzą z gotówki; przy znakach plus to zwrot', () => {
    const fees = rows => parseTransactionsCsv(['Data;Typ;Kwota;Waluta', ...rows].join('\n'), id).valid.map(x => [x.kind, x.price]);
    expect(fees(['2026-01-02;Opłata za rachunek;5;PLN', '2026-01-03;Odsetki;2,5;PLN'])).toEqual([['fee', -5], ['interest', 2.5]]);
    expect(fees(['2026-01-02;Prowizja;-5;PLN', '2026-01-03;Zwrot opłaty;5;PLN'])).toEqual([['fee', -5], ['fee', 5]]);
  });

  it('polski wyciąg: średnik, przecinek dziesiętny, cena z wartości', () => {
    const csv = 'Data transakcji;Walor;K/S;Liczba;Wartość;Prowizja;Waluta\n17.10.2026;PKN.WA;K;10;"1 234,50";4,94;PLN\n18.10.2026;PKN.WA;S;4;520,00;3,90;PLN';
    expect(strip(parseTransactionsCsv(csv, id).valid)).toEqual([
      { date: '2026-10-17', type: 'BUY', symbol: 'PKN.WA', qty: 10, price: 123.45, currency: 'PLN', note: '', fee: 4.94 },
      { date: '2026-10-18', type: 'SELL', symbol: 'PKN.WA', qty: 4, price: 130, currency: 'PLN', note: '', fee: 3.9 },
    ]);
  });

  it('nierozpoznane kolumny da się dopasować ręcznie; bez typu ujemna ilość to sprzedaż', () => {
    const { headers, rows } = readCsv('Kiedy\tCo\tIle\tPo ile\n2026-05-01\tNVDA\t-3\t120');
    const mapping = guessMapping(headers);
    expect(mapping.symbol).toBeNull();
    const fixed = { ...mapping, date: 0, symbol: 1, qty: 2, price: 3 };
    expect(strip(rowsToTransactions(rows, fixed, id).valid)).toEqual([
      { date: '2026-05-01', type: 'SELL', symbol: 'NVDA', qty: 3, price: 120, currency: 'USD', note: '' },
    ]);
  });

  it('mBank eMakler: dane rachunku nad tabelą, nazwy spółek zamiast tickerów', () => {
    const csv = [
      'mBank S.A. Biuro maklerskie;', 'Historia transakcji;', 'Rachunek;12345678;',
      'Czas transakcji;Papier;Giełda;K/S;Liczba;Kurs;Waluta;Prowizja;Waluta;Wartość;Waluta;',
      '05.03.2026 10:12:33;CDPROJEKT;WWA-GPW;K;5;250,40;PLN;4,88;PLN;1 252,00;PLN;',
      '06.03.2026 16:02:01;APPLE INC;USA-NASDAQ;K;2;210,10;USD;5,00;USD;420,20;USD;',
    ].join('\n');
    const { headers, rows } = readCsv(csv);
    const first = rowsToTransactions(rows, guessMapping(headers, rows), id);
    expect(first.valid[0]).toMatchObject({ date: '2026-03-05', type: 'BUY', symbol: 'CDR.WA', qty: 5, price: 250.4, fee: 4.88, currency: 'PLN' });
    expect(first.valid[1]).toMatchObject({ symbol: '', missing: 'APPLE INC' });
    expect(first.unresolved).toEqual([{ key: 'APPLE INC', name: 'APPLE INC', isin: '', currency: 'USD', symbol: '', suffix: '' }]);
    const done = rowsToTransactions(rows, guessMapping(headers, rows), id, { 'APPLE INC': 'AAPL' });
    expect(done.valid[1]).toMatchObject({ symbol: 'AAPL', price: 210.1, currency: 'USD' });
    expect(done.valid[1].missing).toBeUndefined();
  });

  it('mBank: ETF-y jako „IS3N GR ETF”, kurs w euro, a rachunek w złotych', () => {
    const { headers, rows } = readCsv([
      'mBank S.A.;', 'Czas transakcji;Papier;Giełda;K/S;Liczba;Kurs;Waluta;Prowizja;Waluta;Wartość;Waluta',
      '06.11.2026 13:17:31;AAA1 GR ETF;DEU-XETRA;K;2;40,00;EUR;0,00;PLN;340,00;PLN', '06.11.2026 13:17:31;AAA1 GR ETF;DEU-XETRA;K;2;40,00;EUR;8,50;PLN;340,00;PLN',
      '07.11.2026 13:17:31;AAA1 GR ETF;DEU-XETRA;S;1;50,00;EUR;4,25;PLN;1 212,50;PLN', '06.11.2026 10:00:00;BBB LN ETF;GBR-LSE;K;10;12,00;USD;0,00;PLN;480,00;PLN',
      '06.11.2026 10:00:00;CCC US EQUITY;USA-NYSE;K;1;12,00;USD;0,00;PLN;48,00;PLN', '06.11.2026 10:00:00;ETFBW20TR;WWA-GPW;K;1;90,00;PLN;0,00;PLN;90,00;PLN', '06.11.2026 10:00:00;DDD XX ETF;NIEZNANA;K;1;5,00;EUR;0,00;PLN;21,00;PLN',
    ].join('\n'));
    const r = rowsToTransactions(rows, guessMapping(headers, rows), id);
    expect(r.valid.map(t => [t.type, t.symbol, t.price, t.currency, t.fee, t.cashAmount, t.cashCurrency])).toEqual([
      ['BUY', 'AAA1.DE', 40, 'EUR', undefined, -340, 'PLN'], ['BUY', 'AAA1.DE', 40, 'EUR', 2, -348.5, 'PLN'],
      ['SELL', 'AAA1.DE', 50, 'EUR', 0.18, 1208.25, 'PLN'], ['BUY', 'BBB.L', 12, 'USD', undefined, -480, 'PLN'],
      ['BUY', 'CCC', 12, 'USD', undefined, -48, 'PLN'], ['BUY', 'ETFBW20TR.WA', 90, 'PLN', undefined, undefined, undefined], ['BUY', '', 5, 'EUR', undefined, -21, 'PLN'],
    ]);
    expect(r.unresolved.map(u => u.key)).toEqual(['DDD XX ETF']);
    // Sama końcówka giełdy to nie ticker.
    expect(rowsToTransactions(rows, guessMapping(headers, rows), id, { 'DDD XX ETF': '.DE' }).valid.at(-1)).toMatchObject({ symbol: '', missing: 'DDD XX ETF' });
  });

  it('mBank: ETF z Londynu w pensach — cena i prowizja w funtach', () => {
    for (const pence of ['GBX', 'GBp']) {
      const { headers, rows } = readCsv(['mBank S.A.;', 'Czas transakcji;Papier;Giełda;K/S;Liczba;Kurs;Waluta;Prowizja;Waluta;Wartość;Waluta',
        `06.11.2026 10:00:00;AAA LN ETF;GBR-LSE;K;100;950,00;${pence};15,00;PLN;5 100,00;PLN`].join('\n'));
      // 950 funtów to 5100 zł, więc 15 zł prowizji to 2,79 funta.
      expect(rowsToTransactions(rows, guessMapping(headers, rows), id).valid[0]).toMatchObject({ symbol: 'AAA.L', price: 9.5, currency: 'GBP', fee: 2.79, cashAmount: -5115, cashCurrency: 'PLN' });
    }
  });

  it('mBank: prowizja w walucie kursu, a wartość w złotych — prowizja też schodzi z konta', () => {
    const { headers, rows } = readCsv(['mBank S.A.;', 'Czas transakcji;Papier;Giełda;K/S;Liczba;Kurs;Waluta;Prowizja;Waluta;Wartość;Waluta',
      '06.11.2026 10:00:00;AAA GR ETF;DEU-XETRA;K;10;100,00;EUR;5,00;EUR;4 400,00;PLN', '07.11.2026 10:00:00;AAA GR ETF;DEU-XETRA;S;10;100,00;EUR;5,00;EUR;4 400,00;PLN'].join('\n'));
    expect(rowsToTransactions(rows, guessMapping(headers, rows), id).valid.map(t => [t.fee, t.cashAmount])).toEqual([[5, -4422], [5, 4378]]);
  });

  it('giełda z osobnej kolumny: końcówka tickera i wybór notowania', () => {
    const { headers, rows } = readCsv('Data;Typ;Ticker;ISIN;Giełda;Ilość;Cena;Waluta\n2026-04-01;Kupno;SAP;DE0007164600;Xetra;1;200;EUR\n2026-04-01;Kupno;AAPL;US0378331005;NASDAQ;1;200;USD\n2026-04-01;Kupno;;IE00TEST0001;Euronext Amsterdam;1;90;EUR');
    const r = rowsToTransactions(rows, guessMapping(headers, rows), id);
    expect(r.valid.map(t => t.symbol)).toEqual(['SAP.DE', 'AAPL', '']);
    expect(r.unresolved).toEqual([{ key: 'IE00TEST0001', name: '', isin: 'IE00TEST0001', currency: 'EUR', symbol: '', suffix: '.AS' }]);
    const found = [{ symbol: 'ABC.DE' }, { symbol: 'ABC.AS' }];
    expect([pickSymbol(found, 'EUR', '.AS'), pickSymbol(found, 'EUR'), pickSymbol(found, 'EUR', '.MI'), pickSymbol(found, 'USD', '')]).toEqual(['ABC.AS', 'ABC.DE', 'ABC.DE', '']);
    expect(['DEU-XETRA', 'GBR-LSE', 'WWA-GPW', 'XET', 'EAM', 'NDQ', 'USA-NYSE', 'Euronext Paris', 'coś', ''].map(venueSuffix)).toEqual(['.DE', '.L', '.WA', '.DE', '.AS', '', '', '.PA', undefined, undefined]);
  });

  it('Bossa: kupno/sprzedaż w kolumnie bez nazwy', () => {
    const csv = 'data;papier;ISIN;ilość;-;kurs;wartość;prowizja;po prowizji;waluta\n2026-04-01;PKOBP;PLPKO0000016;10;K;62,10;621,00;3,00;624,00;PLN\n2026-05-01;PKOBP;PLPKO0000016;4;S;70,00;280,00;3,00;277,00;PLN';
    expect(parseTransactionsCsv(csv, id).valid.map(x => [x.type, x.symbol, x.qty, x.price, x.fee])).toEqual([['BUY', 'PKO.WA', 10, 62.1, 3], ['SELL', 'PKO.WA', 4, 70, 3]]);
  });

  it('BOŚ, historia finansowa: transakcja w kolumnie „szczegóły”, prowizja w kwocie', () => {
    const csv = [
      'data;tytuł operacji;szczegóły;kwota;waluta',
      '2026-05-20;Przelew z DM BOŚ;;-100,00;PLN',
      '2026-05-19;Opłata za prowadzenie rachunku;;-10,00;PLN',
      '2026-05-18;Podatek od dywidendy ELEKTROTIM;;-3,80;PLN',
      '2026-05-18;Wypłata dywidendy brutto ELEKTROTIM;;20,00;PLN',
      '2026-05-15;Rozliczenie transakcji kupna:;APPLE (US0378331005) 2 x 200.00 USD nr 000000000005;-1610,00;PLN',
      '2026-05-14;Rozliczenie transakcji sprzedaży:;ASBIS (CY1000031710) 4 x 30.00 PLN nr 000000000004;115,00;PLN',
      '2026-05-13;Rozliczenie transakcji sprzedaży:;ASBIS (CY1000031710) 1 x 30.00 PLN nr 000000000003;30,00;PLN',
      '2026-05-12;Rozliczenie transakcji kupna:;ELEKTROTI (PLELEKT00016) 1 000 x 40.50 PLN nr 000000000002;-40653,90;PLN',
      '2026-05-11;Przekształcenie papierów;;0,00;PLN',
      '2026-05-11;Rozliczenie transakcji kupna:;OBLIGACJA (PL0000000001) 2 x 99.50 PLN nr 000000000001;-1994,00;PLN',
      '2026-05-10;Przelew do DM BOŚ;;50000,00;PLN',
    ].join('\n');
    const { headers, rows } = readCsv(csv), r = rowsToTransactions(rows, guessMapping(headers, rows), id);
    expect(r.valid.map(x => [x.type, x.symbol, x.qty, x.price, x.currency, x.fee])).toEqual([
      ['CASH', '', null, -100, 'PLN', undefined], ['CASH', '', null, -10, 'PLN', undefined], ['CASH', '', null, -3.8, 'PLN', undefined],
      ['DIV', 'ELT.WA', null, 20, 'PLN', undefined], ['BUY', '', 2, 200, 'USD', undefined],
      ['SELL', 'ASB.WA', 4, 30, 'PLN', 5], ['SELL', 'ASB.WA', 1, 30, 'PLN', undefined], ['BUY', 'ELT.WA', 1000, 40.5, 'PLN', 153.9],
      ['BUY', '', 2, 997, 'PLN', undefined], ['CASH', '', null, 50000, 'PLN', undefined],
    ]);
    expect(r.valid[4]).toMatchObject({ cashAmount: -1610, cashCurrency: 'PLN' });
    expect(r.valid.map(x => x.kind)).toEqual([undefined, 'fee', 'fee', ...Array(7).fill(undefined)]);
    expect(r.unresolved.map(u => [u.key, u.suffix])).toEqual([['US0378331005', undefined], ['PL0000000001', '.WA']]);
    expect([r.skippedCount, r.skippedTypes]).toEqual([1, [{ type: 'Przekształcenie papierów', n: 1 }]]);
    // Gotówka po imporcie to suma kolumny „kwota”.
    const all = rowsToTransactions(rows, guessMapping(headers, rows), id, { US0378331005: 'AAPL', PL0000000001: 'OBL.WA' }).valid.reverse();
    expect(planImport({}, { incoming: all, rate: () => 1 }).cash.PLN).toBeCloseTo(5793.3, 2);
  });

  it('Trade Republic: ISIN w kolumnie symbolu, płatności kartą jako wypłaty', () => {
    const csv = [
      'datetime,date,account_type,category,type,asset_class,name,symbol,shares,price,amount,fee,tax,currency,original_amount,original_currency,fx_rate,description,transaction_id',
      '"2026-03-01T10:00:00Z","2026-03-01","DEFAULT","CASH","CUSTOMER_INBOUND","","","","","","500.000000","","","EUR","","","","",a',
      '"2026-03-02T10:00:00Z","2026-03-02","DEFAULT","TRADING","BUY","STOCK","Apple","US0378331005","0.5000000000","200.000000","-100.000000","-1.000000","","EUR","","","","",b',
      '"2026-03-03T10:00:00Z","2026-03-03","DEFAULT","CASH","CARD_TRANSACTION","","Sklep","","","","-6.400000","","","EUR","","","","",c',
      '"2026-03-04T10:00:00Z","2026-03-04","DEFAULT","CASH","INTEREST_PAYMENT","","","","","","4.000000","","-1.000000","EUR","","","","",d',
      '"2026-03-05T10:00:00Z","2026-03-05","DEFAULT","CASH","DIVIDEND","STOCK","Apple","US0378331005","0.5000000000","","2.870000","","-0.760000","EUR","3.12","USD","0.919872","",e',
      '"2026-03-06T10:00:00Z","2026-03-06","DEFAULT","CORPORATE_ACTION","SPLIT","STOCK","Apple","US0378331005","1.5000000000","","","","","EUR","","","","",f',
      '"2026-03-07T10:00:00Z","2026-03-07","DEFAULT","TRADING","SELL","STOCK","Apple","US0378331005","-0.2000000000","210.000000","42.000000","-1.000000","","EUR","","","","",g',
    ].join('\n');
    const { headers, rows } = readCsv(csv), r = rowsToTransactions(rows, guessMapping(headers, rows), id, { US0378331005: 'APC.DE' });
    expect(r.valid.map(x => [x.date, x.type, x.symbol, x.qty, x.price, x.currency, x.fee ?? x.tax])).toEqual([
      ['2026-03-01', 'CASH', '', null, 500, 'EUR', undefined], ['2026-03-02', 'BUY', 'APC.DE', 0.5, 200, 'EUR', 1], ['2026-03-03', 'CASH', '', null, -6.4, 'EUR', undefined],
      ['2026-03-04', 'CASH', '', null, 3, 'EUR', undefined], ['2026-03-05', 'DIV', 'APC.DE', null, 2.87, 'EUR', 0.76], ['2026-03-07', 'SELL', 'APC.DE', 0.2, 210, 'EUR', 1],
    ]);
    expect(r.skippedTypes).toEqual([{ type: 'TR SPLIT', n: 1 }]);
  });

  it('ING: historia transakcji bez nagłówka', () => {
    const csv = '2026-04-01;100001;PKOBP;K;10;62,10;621,00;3,00;5000,00\n2026-05-01;100002;PKOBP;S;4;70,00;280,00;3,00;5277,00';
    expect(parseTransactionsCsv(csv, id).valid.map(x => [x.date, x.type, x.symbol, x.qty, x.price, x.fee])).toEqual([['2026-04-01', 'BUY', 'PKO.WA', 10, 62.1, 3], ['2026-05-01', 'SELL', 'PKO.WA', 4, 70, 3]]);
  });

  it('DEGIRO: waluta w kolumnie bez nazwy, opłata w euro przeliczona', () => {
    const csv = [
      'Date,Time,Product,ISIN,Reference exchange,Venue,Quantity,Price,,Local value,,Value EUR,Exchange rate,AutoFX Fee,Transaction and/or third party fees EUR,Total EUR,Order ID',
      '03-02-2026,15:31,MICROSOFT CORP,US5949181045,NDQ,XNAS,2,410.5000,USD,-821.00,USD,-760.19,1.0800,-1.00,-2.00,-763.19,a',
      '10-02-2026,09:05,ASML HOLDING,NL0010273215,EAM,XAMS,-1,700.00,EUR,700.00,EUR,700.00,,0.00,-3.00,697.00,b',
    ].join('\n');
    const { valid, unresolved } = parseTransactionsCsv(csv, id);
    expect(valid.map(x => [x.date, x.type, x.qty, x.price, x.currency, x.fee])).toEqual([['2026-02-03', 'BUY', 2, 410.5, 'USD', 3.24], ['2026-02-10', 'SELL', 1, 700, 'EUR', 3]]);
    expect(unresolved.map(u => u.key)).toEqual(['US5949181045', 'NL0010273215']);
  });

  it('DEGIRO po polsku: ucięte nagłówki', () => {
    const csv = [
      'Data,Czas,Produkt,ISIN,Giełda referenc,Miejsce wykonania,Liczba,Kurs,,Wartość lokalna,,Wartość,,Kurs wymian,Opłata transakcyjna,,Razem,,Identyfikator zlecenia',
      '02-10-2026,15:31,EXXON MOBIL,US30231G1022,NSY,XNYS,3,"100,5000",USD,"-301,50",USD,"-270,00",EUR,"1,1000","-2,00",EUR,"-272,00",EUR,a',
      '03-10-2026,09:05,VANGUARD FTSE ALL-WORLD,IE00BK5BQT80,XET,XETA,2,"140,00",EUR,"-280,00",EUR,"-280,00",EUR,,"-1,00",EUR,"-281,00",EUR,b',
    ].join('\n');
    const { valid, unresolved } = parseTransactionsCsv(csv, id);
    expect(valid.map(x => [x.type, x.qty, x.price, x.currency, x.fee])).toEqual([['BUY', 3, 100.5, 'USD', 2.2], ['BUY', 2, 140, 'EUR', 1]]);
    expect(unresolved.map(u => u.suffix)).toEqual(['', '.DE']);
  });

  it('Revolut: ETF w euro z giełdą i podział akcji', () => {
    const file = rows => parseTransactionsCsv(['Date,Ticker,Type,Quantity,Price per share,Total Amount,Currency,FX Rate', ...rows].join('\n'), id);
    const buy = 'T10:00:00Z,NVDA,BUY - MARKET,2,USD 1200,USD 2400,USD,1', split = q => `2026-06-10T04:00:00Z,NVDA,STOCK SPLIT,${q},,USD 0,USD,1`;
    const ratio = rows => file([`2026-01-05${buy}`, ...rows]).valid.find(t => t.type === 'SPLIT');
    expect(ratio([split(20)])).toMatchObject({ symbol: 'NVDA', ratio: 10, qty: null, price: null, date: '2026-06-10' });
    // Ilość dodana (18), a nie łączna: rozstrzyga cena po podziale.
    expect(ratio([split(18), '2026-07-01T10:00:00Z,NVDA,SELL - MARKET,5,USD 125,USD 625,USD,1']).ratio).toBe(10);
    expect(ratio([split(20), '2026-07-01T10:00:00Z,NVDA,SELL - MARKET,5,USD 125,USD 625,USD,1']).ratio).toBe(10);
    expect(ratio([split(0.2)]).ratio).toBeCloseTo(0.1, 9);
    // Cały plik do pustego portfela: 2 akcje → 20, sprzedane 5.
    const all = file([`2026-01-05${buy}`, split(20), '2026-07-01T10:00:00Z,NVDA,SELL - MARKET,5,USD 125,USD 625,USD,1']).valid;
    expect(planImport({}, { incoming: all, rate: () => 1 }).holdings).toMatchObject([{ symbol: 'NVDA', qty: 15, avgPrice: 120 }]);
    const lost = file([split(20)]);
    expect([lost.valid, lost.skippedTypes]).toEqual([[], [{ type: 'STOCK SPLIT', n: 1 }]]);
    const etf = file(['2026-01-05T10:00:00Z,VUSA,BUY - MARKET,2,EUR 100,EUR 200,EUR,1', '2026-01-05T10:00:00Z,SAP,BUY - MARKET,1,EUR 200,EUR 200,EUR,1']);
    expect(etf.valid[0].symbol).toBe('VUSA.DE');
    expect(etf.unresolved.map(u => [u.symbol, u.currency])).toEqual([['SAP', 'EUR']]);
  });

  it('Interactive Brokers: podział akcji', () => {
    const { valid, skippedTypes } = parseTransactionsCsv([
      'Trades,Header,DataDiscriminator,Asset Category,Currency,Symbol,Date/Time,Quantity,T. Price,C. Price,Proceeds,Comm/Fee', 'Trades,Data,Order,Stocks,USD,NVDA,"2026-01-05, 10:30:00",1,1200,1200,-1200,-1',
      'Corporate Actions,Header,Asset Category,Currency,Report Date,Date/Time,Description,Quantity', 'Corporate Actions,Data,Stocks,USD,2026-06-10,"2026-06-09, 20:25:00","NVDA(US67066G1040) Split 10 for 1 (NVDA, NVIDIA CORP, US67066G1040)",9', 'Corporate Actions,Data,Total,,,,,',
    ].join('\n'), id);
    expect(valid[1]).toMatchObject({ type: 'SPLIT', symbol: 'NVDA', ratio: 10, qty: null, date: '2026-06-10' });
    expect(skippedTypes).toEqual([]);
  });

  it('Interactive Brokers: transakcje, dywidenda z podatkiem, wpłata', () => {
    const csv = [
      'Statement,Header,Field Name,Field Value', 'Statement,Data,Title,Activity Statement',
      'Trades,Header,DataDiscriminator,Asset Category,Currency,Symbol,Date/Time,Quantity,T. Price,C. Price,Proceeds,Comm/Fee,Basis,Realized P/L,MTM P/L,Code',
      'Trades,Data,Order,Stocks,USD,AAPL,"2026-01-05, 10:30:00",10,200.5,201,-2005,-1,2006,0,5,O',
      'Trades,Data,Order,Stocks,PLN,CDR,"2026-01-06, 10:30:00","-1,000",250,251,250000,-125,0,0,0,C',
      'Trades,Data,Order,Forex,PLN,USD.PLN,"2026-01-06, 10:30:00",100,4,4,-400,-2,,,0,', 'Trades,SubTotal,,Stocks,USD,AAPL,,10,,,-2005,-1,2006,0,5,',
      'Deposits & Withdrawals,Header,Currency,Settle Date,Description,Amount', 'Deposits & Withdrawals,Data,PLN,2026-01-02,Electronic Fund Transfer,5000', 'Deposits & Withdrawals,Data,Total,,,5000',
      'Dividends,Header,Currency,Date,Description,Amount', 'Dividends,Data,USD,2026-02-12,AAPL(US0378331005) Cash Dividend USD 0.25 per Share (Ordinary Dividend),2.5', 'Dividends,Data,Total,,,2.5',
      'Withholding Tax,Header,Currency,Date,Description,Amount,Code', 'Withholding Tax,Data,USD,2026-02-12,AAPL(US0378331005) Cash Dividend USD 0.25 per Share - US Tax,-0.38,',
      'Financial Instrument Information,Header,Asset Category,Symbol,Description,Conid,Security ID,Underlying,Listing Exch,Multiplier,Type,Code',
      'Financial Instrument Information,Data,Stocks,AAPL,APPLE INC,265598,US0378331005,AAPL,NASDAQ,1,COMMON,', 'Financial Instrument Information,Data,Stocks,CDR,CD PROJEKT SA,1,PLOPTTC00011,CDR,WSE,1,COMMON,',
    ].join('\n');
    const { valid, unresolved, skippedTypes } = parseTransactionsCsv(csv, id);
    expect(valid.map(x => [x.date, x.type, x.symbol, x.qty, x.price, x.currency, x.fee ?? x.tax])).toEqual([
      ['2026-01-05', 'BUY', 'AAPL', 10, 200.5, 'USD', 1], ['2026-01-06', 'SELL', 'CDR.WA', 1000, 250, 'PLN', 125],
      ['2026-02-12', 'DIV', 'AAPL', null, 2.5, 'USD', 0.38], ['2026-01-02', 'CASH', '', null, 5000, 'PLN', undefined],
    ]);
    expect(unresolved).toEqual([]);
    expect(skippedTypes).toEqual([{ type: 'Forex', n: 1 }]);
  });

  it('Interactive Brokers: przecinek tysięcy w kwotach, pominięte operacje z nazwy', () => {
    const { valid, skippedCount, skippedTypes } = parseTransactionsCsv([
      'Trades,Header,DataDiscriminator,Asset Category,Currency,Symbol,Date/Time,Quantity,T. Price,C. Price,Proceeds,Comm/Fee',
      'Trades,Data,Order,Stocks,USD,NVR,"2026-01-05, 10:30:00",1,"7,250",7250,-7250,-1', 'Trades,Data,Order,Equity and Index Options,USD,AAPL C200,"2026-01-05, 10:30:00",1,2.5,2.5,-250,-1',
      'Dividends,Header,Currency,Date,Description,Amount', 'Dividends,Data,USD,2026-02-12,AAPL(US0378331005) Cash Dividend,"1,250"',
      'Deposits & Withdrawals,Header,Currency,Settle Date,Description,Amount', 'Deposits & Withdrawals,Data,EUR,2026-01-02,Transfer,"5,000"', 'Deposits & Withdrawals,Data,EUR,2026-01-03,Transfer,"-2,000"',
      'Interest,Header,Currency,Date,Description,Amount', 'Interest,Data,USD,2026-02-04,Credit Interest,3.2', 'Interest,Data,Total,,,3.2',
      'Corporate Actions,Header,Asset Category,Currency,Report Date,Date/Time,Description,Quantity', 'Corporate Actions,Data,Stocks,USD,2026-06-10,"2026-06-09, 20:25:00",NVDA Split 10 for 1,90', 'Corporate Actions,Data,Total,,,,,',
    ].join('\n'), id);
    expect(valid.map(x => [x.type, x.symbol, x.price])).toEqual([['BUY', 'NVR', 7250], ['DIV', 'AAPL', 1250], ['CASH', '', 5000], ['CASH', '', -2000], ['CASH', '', 3.2]]);
    expect(skippedCount).toBe(2);
    expect(skippedTypes.map(x => x.type)).toEqual(['Equity and Index Options', 'Corporate Actions']);
  });

  it('amerykański plik: jedna data z dniem powyżej 12 wystarczy, by miesiąc czytać jako pierwszy', () => {
    const file = second => parseTransactionsCsv(`Date,Action,Ticker,Quantity,Price\n03/04/2026,Buy,AAPL,1,200\n${second},Buy,AAPL,1,200`, id).valid.map(x => x.date);
    expect(file('10/17/2026')).toEqual(['2026-03-04', '2026-10-17']);
    expect(file('17/10/2026')).toEqual(['2026-04-03', '2026-10-17']);
  });

  it('Trading 212: Londyn w pensach, znany ETF w euro ma giełdę, reszta wymaga wskazania', () => {
    const csv = 'Action,Time,ISIN,Ticker,Name,No. of shares,Price / share,Currency (Price / share),Exchange rate,Total,Currency (Total)\nMarket buy,2026-01-03 15:31:12,IE00BFMXXD54,VUAA,Vanguard S&P 500,2,95.10,EUR,4.3,820,PLN\nMarket buy,2026-01-03 15:31:12,GB00B10RZP78,ULVR,Unilever,1,4550,GBX,0.05,227,PLN';
    const { valid, unresolved } = parseTransactionsCsv(csv, id);
    expect(valid[0].symbol).toBe('VUAA.DE');
    expect(valid[1]).toMatchObject({ price: 45.5, currency: 'GBP' });
    expect(unresolved.map(u => [u.symbol, u.currency])).toEqual([['ULVR', 'GBP']]);
  });
});

describe('csvBrokers', () => {
  it('Windows-1250 i UTF-8', () => {
    expect(decodeCsv(new Uint8Array([0x47, 0x69, 0x65, 0xB3, 0x64, 0x61]).buffer)).toBe('Giełda');
    expect(decodeCsv(new TextEncoder().encode('Giełda').buffer)).toBe('Giełda');
  });

  it('pickSymbol: giełda zgodna z walutą albo nic', () => {
    const results = [{ symbol: 'VUAA.L' }, { symbol: 'VUAA.DE' }];
    expect(pickSymbol(results, 'EUR')).toBe('VUAA.DE');
    expect(pickSymbol(results, 'USD')).toBe('');
  });
});
