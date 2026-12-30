import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeCsv } from './csvBrokers.js';
import { readImportFile, readTableSource, readTextSources } from './importFile.js';
import { markupSheets, readXls } from './oldExcel.js';
import { parseDate } from './transactionsCsv.js';

// Ta sama zmyślona historia zapisana na sposoby, w jakie biura i arkusze generują pliki: wynik ma być ten sam.
const short = t => [t.date, t.type, t.symbol, t.qty, t.price, t.currency, t.fee];
const EXPECTED = [['2026-01-14', 'BUY', 'KGH.WA', 100, 1150.5, 'PLN', 28.5], ['2026-02-19', 'SELL', 'KGH.WA', 40, 1160, 'PLN', 12]];
const read = async (content, name = 'plik') => (await readImportFile(new File([content], name), 'PLN')).flatMap(s => (s.kind === 'table' ? readTableSource(s).transactions : [{ error: s.error }])).map(t => (t.error ? t : short(t)));
const L = (...lines) => lines.join('\r\n');

const TEXT = {
  'Excel z „sep=” na górze': L('sep=;', 'Data transakcji;Typ;Nazwa;Ilość;Cena;Prowizja;Waluta', '14.01.2026;Kupno;KGHM;100;1 150,50;28,50;PLN', '19.02.2026;Sprzedaż;KGHM;40;1 160,00;12,00;PLN'),
  'kreska pionowa, jednostki w nagłówkach': L('Data transakcji|Kupno/Sprzedaż|Walor|Ilość [szt.]|Kurs [PLN]|Prowizja [PLN]', '14.01.2026 10:30|K|KGHM|100|1150,50|28,50', '19.02.2026 11:00|S|KGHM|40|1160,00|12,00'),
  'całe wiersze w cudzysłowach': L('"Data;Typ;Nazwa;Ilość;Cena;Prowizja;Waluta"', '"14.01.2026;Kupno;KGHM;100;1150,50;28,50;PLN"', '"19.02.2026;Sprzedaż;KGHM;40;1160,00;12,00;PLN"'),
  'opis złamany na dwie linie': 'Data,Typ,Nazwa,Ilość,Cena,Prowizja,Waluta,Opis\n14.01.2026,Kupno,KGHM,100,"1150,50","28,50",PLN,"zakup\nna GPW"\n19.02.2026,Sprzedaż,KGHM,40,"1160,00",12,PLN,"zysk"',
  'waluta wpisana przy kwocie, bez polskich znaków': L('Data operacji;Rodzaj operacji;Nazwa instrumentu;Ilosc;Cena jednostkowa;Oplata', '2026-01-14;Zakup;KGHM;100 szt.;1 150,50 zł;28,50 zł', '2026-02-19;Sprzedaz;KGHM;40 szt.;1 160,00 zł;12,00 zł'),
  'nagłówki z programu, daty bez separatorów': L('trade_date,side,symbol,quantity,trade_price,commission,currency', '20260114,BUY,KGH.WA,100,1150.50,28.50,PLN', '20260219,SELL,KGH.WA,40,1160,12,PLN'),
  'nagłówki sklejone, amerykańskie daty': L('TradeDate,Side,Ticker,Shares,TradePrice,TotalFees,Ccy', '01/14/2026,Buy,KGH.WA,100,"1,150.50",28.50,PLN', '02/19/2026,Sell,KGH.WA,40,"1,160.00",12.00,PLN'),
  'data rozliczenia, typ zlecenia i limit nie mylą': L('Data rozliczenia;Data i czas zawarcia;Typ zlecenia;Strona transakcji;Papier wartościowy;Limit ceny;Kurs transakcji;Wolumen;Wartość rynkowa;Prowizja maklerska;Waluta prowizji;Waluta instrumentu', '16.01.2026;14.01.2026 10:30;Limit;Kupno;KGHM;1200,00;1150,50;100;1;28,50;PLN;PLN', '21.02.2026;19.02.2026 11:00;PKC;Sprzedaż;KGHM;;1160,00;40;1;12,00;PLN;PLN'),
  'typ papieru w kolumnie „Typ”, strona pod inną nazwą': L('Data;Typ;Nazwa;Co zrobiono;Ilość;Cena;Prowizja;Waluta', '14.01.2026;Akcje;KGHM;Kupno;100;1150,50;28,50;PLN', '19.02.2026;Akcje;KGHM;Sprzedaż;40;1160,00;12,00;PLN'),
  'historia zleceń: liczy się wykonana ilość, reszta odpada': L('Data zlecenia;Walor;Oferta;Ilość zlecona;Ilość zrealizowana;Limit;Kurs realizacji;Prowizja;Waluta;Status', '14.01.2026;KGHM;Kupno;150;100;1200;1150,50;28,50;PLN;Zrealizowane częściowo', '15.01.2026;KGHM;Kupno;10;0;1000;;;PLN;Aktywne', '16.01.2026;KGHM;Kupno;10;10;1000;1000;;PLN;Wygasłe', '19.02.2026;KGHM;Sprzedaż;40;40;1100;1160;12;PLN;Zrealizowane'),
  'godzina w osobnej kolumnie „Czas” przed datą': L('Czas;Data;Typ;Nazwa;Ilość;Cena;Prowizja;Waluta', '10:30;14-01-2026;Kupno;KGHM;100;1150,50;28,50;PLN', '11:00;19-02-2026;Sprzedaż;KGHM;40;1160;12;PLN'),
  'data pod nietypową nazwą, dwucyfrowy rok': L('Kiedy;Typ;Nazwa;Ilość;Cena;Prowizja;Waluta', '14.01.26;nabycie;KGHM;100;1150,50;28,50;PLN', '19.02.26;zbycie;KGHM;40;1160;12;PLN'),
  'waluta jako „zł”': L('Data;Typ;Nazwa;Ilość;Cena;Prowizja;Waluta', '14.01.2026;Kupno;KGHM;100;1150,50;28,50;zł', '19.02.2026;Sprzedaż;KGHM;40;1160;12;zł'),
  'bez kolumny kupno/sprzedaż: znak ilości': L('Data;Nazwa;Ilość;Cena;Prowizja;Waluta', '14.01.2026;KGHM;100;1150,50;28,50;PLN', '19.02.2026;KGHM;-40;1160;12;PLN'),
  'bez kolumny kupno/sprzedaż: znak kwoty': L('Data;Nazwa;Ilość;Cena;Kwota;Prowizja;Waluta', '14.01.2026;KGHM;100;1150,50;-115078,50;28,50;PLN', '19.02.2026;KGHM;40;1160;46388,00;12;PLN'),
};

describe('jedna historia, różne pliki', () => {
  it.each(Object.entries(TEXT))('%s', async (_, text) => { expect(await read(text)).toEqual(EXPECTED); });

  it('kodowania: UTF-16 z Excela, ISO-8859-2, Windows-1250', () => {
    const text = 'Sprzedaż ąśź', le = Uint8Array.from([...text].flatMap(c => [c.charCodeAt(0) & 255, c.charCodeAt(0) >> 8])), be = Uint8Array.from([...text].flatMap(c => [c.charCodeAt(0) >> 8, c.charCodeAt(0) & 255]));
    expect(decodeCsv(le.buffer)).toBe(text);
    expect(decodeCsv(Uint8Array.from([0xfe, 0xff, ...be]).buffer).replace(/^\uFEFF/, '')).toBe(text);
    const ascii = [...'Sprzeda'].map(c => c.charCodeAt(0));
    expect(decodeCsv(Uint8Array.from([...ascii, 0xbf, 32, 0xb1, 0xb6, 0xbc]).buffer)).toBe(text);
    expect(decodeCsv(Uint8Array.from([...ascii, 0xbf, 32, 0xb9, 0x9c, 0x9f]).buffer)).toBe(text);
  });

  it('tabela HTML z końcówką .xls: niedomknięte komórki, encje, scalony tytuł', async () => {
    const html = '<html><head><meta charset="utf-8"><style>td{color:red}</style></head><body><table border=1><tr><td colspan=6><b>Historia</b></td></tr><tr><th>Data<th>Typ<th>Nazwa<th>Ilo&#347;&#263;<th>Cena (PLN)<th>Prowizja<tr><td>14.01.2026<td>Kupno<td>KGHM<td>100<td>1&nbsp;150,50<td>28,50<tr><td>19.02.2026</td><td>Sprzeda&#380;</td><td>KGHM</td><td>40</td><td>1&nbsp;160,00</td><td>12,00</td></tr></table></body></html>';
    expect(await read(html, 'historia.xls')).toEqual(EXPECTED);
  });

  it('Excel XML 2003: pominięte puste komórki i daty z godziną', async () => {
    const cell = (v, type = 'String', extra = '') => `<Cell${extra}><Data ss:Type="${type}">${v}</Data></Cell>`, row = (...c) => `<Row>${c.join('')}</Row>`;
    const xml = `<?xml version="1.0"?><?mso-application progid="Excel.Sheet"?><Workbook xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><Worksheet ss:Name="Historia &amp; spółka"><Table>${row(...['Data', 'Typ', 'ISIN', 'Nazwa', 'Ilość', 'Cena', 'Prowizja', 'Waluta'].map(h => cell(h)))}${row(cell('2026-01-14T10:30:00.000', 'DateTime'), cell('Kupno'), cell('KGHM', 'String', ' ss:Index="4"'), cell(100, 'Number'), cell(1150.5, 'Number'), cell(28.5, 'Number'), cell('PLN'))}${row(cell('2026-02-19T11:00:00.000', 'DateTime'), cell('Sprzedaż'), cell('KGHM', 'String', ' ss:Index="4"'), cell(40, 'Number'), cell(1160, 'Number'), cell(12, 'Number'), cell('PLN'))}</Table></Worksheet></Workbook>`;
    expect(await read(xml, 'historia.xls')).toEqual(EXPECTED);
    expect(markupSheets(xml)[0].name).toBe('Historia & spółka');
  });

  it('prawdziwy stary Excel: dwa arkusze, tytuł nad tabelą, polskie znaki, długa tabela napisów', async () => {
    const bytes = new Uint8Array(readFileSync(new URL('./testdata/stary-excel.xls', import.meta.url))), sheets = readXls(bytes);
    expect(sheets.map(s => [s.name, s.rows.length])).toEqual([['Info', 1], ['Historia ąę', 48]]);
    expect(sheets[1].rows.at(-1)).toEqual(['2026-01-17 10:30', 'Sprzedaż', 'KGHM', 54, 150.25, 1.5, 'Zażółć gęślą jaźń 44 '.repeat(5)]);
    const tx = await read(bytes, 'historia.xls');
    expect([tx.length, tx[0], tx.filter(t => t[1] === 'SELL').length]).toEqual([45, ['2026-01-01', 'BUY', 'KGH.WA', 10, 150.25, 'PLN', 1.5], 9]);
    expect(await read(bytes.slice(0, 900), 'uciety.xls')).toEqual([{ error: 'bi_xls_unsupported' }]);
  });
});

it('operacje pieniężne: osobne kolumny wpływów i wydatków', () => {
  const [s] = readTextSources('p.csv', L('Data operacji;Rodzaj operacji;Uznania;Obciążenia;Waluta', '10.01.2026;Wpłata;1 000,00;;PLN', '20.01.2026;Wypłata;;200,00;PLN', '21.01.2026;Opłata za rachunek;;5,00;PLN'), 'PLN');
  expect(readTableSource(s).transactions.map(t => [t.date, t.type, t.price])).toEqual([['2026-01-10', 'CASH', 1000], ['2026-01-20', 'CASH', -200], ['2026-01-21', 'CASH', -5]]);
});

it('lista posiadanych akcji zostaje listą, także z dodatkowymi kolumnami', () => {
  const [s] = readTextSources('p.csv', L('Nazwa papieru;Liczba sztuk;Średnia cena nabycia;Kurs bieżący;Wartość rynkowa;Data nabycia;Waluta', 'KGHM;10;150,00;160,00;1600,00;14.01.2026;PLN'), 'PLN');
  expect(readTableSource(s)).toMatchObject({ transactions: [], lots: [{ symbol: 'KGH.WA', qty: 10, avgPrice: 150 }] });
});

it('trzyliterowa nazwa spółki w złotych to GPW, a przy giełdzie z USA nie', () => {
  const symbols = (...lines) => readTableSource(readTextSources('p.csv', L(...lines), 'PLN')[0]).transactions.map(t => t.symbol);
  expect(symbols('Data;Typ;Nazwa;Ilość;Cena;Waluta', '14.01.2026;Kupno;PZU;1;5;PLN', '15.01.2026;Kupno;xtb;1;5;PLN')).toEqual(['PZU.WA', 'XTB.WA']);
  expect(symbols('Data;Typ;Nazwa;Ilość;Cena;Waluta;Giełda', '14.01.2026;Kupno;IBM;1;5;PLN;NYSE', '14.01.2026;Kupno;PZU;1;5;PLN;GPW')).toEqual(['IBM', 'PZU.WA']);
});

it('zapisy dat', () => {
  expect(['2 kwietnia 2025', '2 kwi 2025', '02-Apr-2025', 'Apr 2, 2025', '02.04.25', '20250402', '45749', '45749.5', '2025-04-02T10:00:00Z', '2/4/2025 10:00'].map(d => parseDate(d))).toEqual(Array(10).fill('2025-04-02'));
  expect(['Razem', '12345', '150,25', '10:30', ''].map(d => parseDate(d))).toEqual(Array(5).fill(''));
});
