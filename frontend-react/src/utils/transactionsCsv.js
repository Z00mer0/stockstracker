// Import transakcji z pliku CSV (strona Transakcje) — z dowolnego biura.
//
// Kolumny dopasowujemy po nagłówkach (nasz eksport po polsku i angielsku,
// typowe nazwy z wyciągów biur: mBank, Bossa, Trading 212, DEGIRO, Revolut;
// Interactive Brokers przez ibkrRows), a okno importu
// pozwala każde dopasowanie poprawić ręcznie. Liczby „1 234,56", „$12.30",
// „USD 12.30" i daty „17.10.2026", „2026-10-17 14:30" są rozpoznawane.

import { bossaRows, COMMON_HEADERS, degiroRows, gpwTicker, ibkrRows, ING_HEADERS, isIngHistory, isPence, mbankRows, tradeRepublicRows, venueSuffix } from './csvBrokers.js';
import { flexRows, ingCashRows, isCashHeader, isFlexHeader, isIngCash, moreBrokerRows } from './csvMoreBrokers.js';
import { localDate } from './localDate.js';
import { excelSerialToISO } from './spreadsheet.js';
import { brokerCurrency, normalizeSymbol } from './brokerImport.js';
import { cleanNote } from './importNote.js';
import { etfListing } from './etf.js';
import { EXTRA_FIELDS } from './exporters.js';

export const CSV_FIELDS = ['date', 'type', 'symbol', 'name', 'isin', 'qty', 'price', 'total', 'currency', 'totalCurrency', 'fee', 'tax', 'note', 'exchange'];
const OWN_FIELDS = [...CSV_FIELDS, 'extra'];      // „extra” ma tylko eksport z tej aplikacji — bez wyboru w oknie

// Nagłówek (małe litery, bez cudzysłowów i podwójnych spacji) → pole.
const SYNONYMS = {
  date: ['data', 'date', 'time', 'czas', 'data transakcji', 'data operacji', 'trade date', 'date/time', 'datetime', 'czas transakcji', 'data zawarcia', 'czas zawarcia', 'data realizacji', 'data zlecenia'],
  type: ['typ', 'type', 'action', 'rodzaj', 'operacja', 'transaction type', 'k/s', 'kierunek', 'oferta', 'strona', 'side', 'buy/sell', 'typ transakcji', 'typ operacji', 'rodzaj transakcji', 'rodzaj operacji', 'kupno/sprzedaż'],
  symbol: ['symbol', 'ticker'],
  name: ['papier', 'walor', 'instrument', 'product', 'produkt', 'nazwa', 'name', 'papier wartościowy', 'instrument finansowy', 'nazwa instrumentu', 'nazwa papieru'],
  isin: ['isin', 'kod isin'],
  exchange: ['giełda', 'gielda', 'exchange', 'stock exchange', 'rynek', 'market'],
  qty: ['ilość', 'ilosc', 'qty', 'quantity', 'no. of shares', 'shares', 'liczba', 'liczba akcji', 'wolumen', 'liczba sztuk'],
  price: ['cena', 'price', 'price / share', 'price per share', 'kurs', 'cena jednostkowa', 'kurs wykonania', 'cena wykonania', 'kurs transakcji', 'cena transakcji'],
  total: ['total', 'total amount', 'wartość', 'wartosc', 'amount', 'kwota', 'value'],
  currency: ['waluta', 'currency', 'currency (price / share)', 'waluta transakcji', 'waluta notowania'],
  totalCurrency: ['currency (total)'],
  fee: ['prowizja', 'fee', 'fees', 'commission', 'charge amount', 'opłata', 'oplata'],
  tax: ['withholding tax', 'podatek', 'tax', 'podatek u źródła', 'podatek pobrany', 'tax withheld'],
  note: ['uwaga', 'notatka', 'note', 'notes'],      // bez „komentarz”/„opis”: biura wpisują tam dane przelewu
  extra: ['dane dodatkowe', 'extra data'],
};
const HEADER_FIELD = Object.fromEntries(Object.entries(SYNONYMS).flatMap(([f, names]) => names.map(n => [n, f])));
const normHeader = h => String(h ?? '').replace(/['"]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
const exactField = h => HEADER_FIELD[normHeader(h)];
// Nagłówki spoza listy: „Ilość [szt.]”, „Data_transakcji”, „TradeDate”, „Kurs wykonania (PLN)”. Rozpoznajemy je po
// pierwszych słowach, bez polskich znaków; drugi wzorzec odrzuca podobne kolumny o innym znaczeniu.
const PATTERNS = [
  ['isin', /\bisin\b/],
  ['type', /^(typ|rodzaj|strona|kierunek|operacja|transakcja|action|side|transaction type|direction)\b|kupno ?\/ ?sprzedaz|^[ksb] ?\/ ?[ksb]$|buy ?\/ ?sell/, /zlecen|order type|papier|instrument|aktyw|asset|rachun|kont/],
  ['date', /^(data|czas|dzien|date|time)\b.*(transakc|zawarc|operacj|realiz|wykon|sesj|godzin|czas|zlecen)|\b(transaction|trade|execution|executed|order|deal)\b.*\b(date|time|at|on)$/, /rozlicz|settle|waznosc/],
  ['exchange', /^(gielda|rynek|exchange|market|venue|system obrotu)\b/, /rate|price|value|kurs|cena|wartosc/],
  ['fee', /^(prowizja|oplat|koszt|commission|fees?)|\b(commission|fees?|prowizja)$/, /walut|currency|%|stawka/],
  ['tax', /^(podatek|tax|wht)\b|\b(tax|podatek)$/, /walut|currency|id$|%|stawka/],
  ['qty', /^(ilosc|liczba|wolumen|volume|quantity|qty|units|shares|szt|sztuk|filled)\b|\b(quantity|qty|shares|wolumen)$/, /transakcji|zlecen|walut|currency|pozostal|remaining|open/],
  ['price', /^(cena|kurs|price)\b|\b(price|cena|kurs)$/, /walut|currency|przewalut|przelicz|zamkn|biezac|aktualn|limit|stop|close|market|current|wymiany|\bfx\b/],
  ['total', /^(wartosc|kwota|suma|total|amount|value|obrot|gross|net)\b|\b(amount|value|total|wartosc|kwota)$/, /walut|currency|prowiz|podat|fee|commission|tax|rynkow|market|biezac|nominal|przewalut/],
  ['currency', /^(waluta|currency|ccy)\b|\b(currency|waluta)$/, /prowiz|rozlicz|rachunk|fee|commission|settle|account|kwota|wartosc|podat|tax/],
  ['symbol', /^(ticker|symbol|kod papieru|kod instrumentu|skrot)\b|\b(ticker|symbol)$/, /isin/],
  ['name', /^(papier|walor|instrument|nazwa|spolka|akcja|aktywo|emitent|security|asset|stock|company)\b/, /typ|type|class|rachun|account|klas|walut/],
];
const PLAIN = { ł: 'l', Ł: 'l' };
const plainHeader = h => normHeader(String(h ?? '').replace(/([a-z])([A-Z])/g, '$1 $2')).replace(/ł/g, c => PLAIN[c]).normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[[(][^\])]*[\])]/g, ' ').replace(/[_.:*-]+/g, ' ').replace(/\s+/g, ' ').trim();
const looseField = h => { const p = plainHeader(h); return p && p.length <= 40 ? PATTERNS.find(([, yes, no]) => yes.test(p) && !no?.test(p))?.[0] : undefined; };
const fieldOf = h => exactField(h) ?? looseField(h);

function splitLine(line, delimiter) {
  const result = [];
  let inQuote = false;
  let cur = '';
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuote && line[i + 1] === '"') { cur += '"'; i++; }
      else inQuote = !inQuote;
    } else if (ch === delimiter && !inQuote) {
      result.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  result.push(cur);
  return result.map(c => c.trim());
}

// Średnia cena zakupu — kolumna z listy pozycji. Ma pierwszeństwo przed bieżącym kursem.
const AVG_PRICE = /^(śr\.?|średnia|średni|avg\.?|average)( |$)|(nabycia|zakupu)$|^cost basis/;

// Rozpoznane kolumny w wierszu; historia pieniężna („Data;Opis;Kwota”) ma ich mało, a jest nagłówkiem.
const known = cells => Math.max(new Set(cells.map(fieldOf).filter(Boolean)).size, isCashHeader(cells) ? 3 : 0);
// Zlecenia odrzucone, wygasłe i transakcje unieważnione zostają w pliku ze swoim stanem (PKO BP).
const CANCELLED = /^(unieważn|anulow|odrzuc|wygas|niezrealiz|oczekuj|cancel|reject|expired|pending)/i;

// Wiersz nagłówka: ten z największą liczbą znanych kolumn. mBank i Bossa mają nad tabelą
// dane rachunku. Plik bez nagłówka („PKO.WA;10;50,20;PLN;2024-01-15”): symbol, ilość, cena, waluta, data.
const LIST_HEADERS = ['symbol', 'qty', 'price', 'currency', 'date'];
function table(lines) {
  const top = lines.slice(0, 40).map(known), best = Math.max(...top);
  const first = lines[0];
  if (lines.some(isFlexHeader)) return flexRows(lines);
  if (isIngHistory(lines)) return { headers: ING_HEADERS, rows: lines };
  if (isIngCash(lines)) return ingCashRows(lines);
  if (best < 2 && first.length >= 3 && parseNumber(first[1]) > 0 && parseNumber(first[2]) > 0) return { headers: LIST_HEADERS, rows: lines };
  const at = best >= 3 ? top.indexOf(best) : 0;
  const headers = lines[at], state = headers.findIndex(h => /^(status|stan)( |$)/i.test(h));
  const rows = lines.slice(at + 1).filter(r => state < 0 || !CANCELLED.test(r[state] ?? ''));
  const common = degiroRows(headers, rows) ?? tradeRepublicRows(headers, rows);
  return common ? { headers: COMMON_HEADERS, rows: common } : mbankRows(headers, rows) ?? bossaRows(headers, rows) ?? moreBrokerRows(headers, rows) ?? withColumns(headers, rows);
}

// Waluta w nagłówku („Cena [PLN]”, „Kwota (EUR)”) i osobne kolumny wpływów i wydatków
// dostają własną kolumnę, żeby dalej szły tą samą drogą co reszta plików.
const HEADER_CURRENCY = /[[( ](PLN|USD|EUR|GBP|CHF|CZK|SEK|NOK|DKK|HUF|CAD|JPY)[\])]?$/;
function withColumns(headers, rows) {
  const fields = headers.map(fieldOf), plainNames = headers.map(plainHeader);
  const add = [];
  if (!fields.includes('currency')) {
    const code = ['price', 'total'].map(f => HEADER_CURRENCY.exec(String(headers[fields.indexOf(f)] ?? '').trim())?.[1]).find(Boolean);
    if (code) add.push(['Waluta', () => code]);
  }
  const plus = plainNames.findIndex(n => /^(uznania?|wplywy?|credit|przychod)$/.test(n)), minus = plainNames.findIndex(n => /^(obciazeni[ae]|wydatk?i?|wyplywy?|debit|rozchod)$/.test(n));
  if (plus >= 0 && minus >= 0 && !fields.includes('total')) add.push(['Kwota', r => { const [a, b] = [r[plus], r[minus]].map(x => Math.abs(parseNumber(x)) || 0); return a || b ? String(a - b) : ''; }]);
  if (!add.length) return { headers, rows };
  return { headers: [...headers, ...add.map(([h]) => h)], rows: rows.map(r => [...headers.map((_, i) => r[i] ?? ''), ...add.map(([, f]) => f(r))]) };
}

// Arkusz Excela (tablica wierszy) → { headers, rows } jak z CSV. Daty w Excelu bywają liczbą dni.
export function readRows(sheet) {
  const lines = sheet.map(r => r.map(c => String(c ?? '').trim())).filter(r => r.some(Boolean));
  if (!lines.length) return { headers: [], rows: [] };
  const out = table(lines), dates = out.headers.map((h, i) => (fieldOf(h) === 'date' ? i : -1)).filter(i => i >= 0);
  return { ...out, rows: out.rows.map(r => r.map((c, i) => (dates.includes(i) && /^\d{5}(\.\d+)?$/.test(c) ? excelSerialToISO(Math.floor(c)) : c))) };
}

const DELIMITERS = [';', '\t', ',', '|'];
// Wiersze pliku. Opis w cudzysłowie bywa złamany na kilka linii, Excel dopisuje „sep=;”,
// a plik zapisany ponownie w Excelu ma czasem całe wiersze w cudzysłowach.
function csvLines(text) {
  const raw = String(text ?? '').replace(/^\uFEFF/, '').split(/\r\n|\n|\r/), out = [], odd = l => (l.match(/"/g)?.length ?? 0) % 2 === 1;
  for (let i = 0; i < raw.length; i++) {
    const end = odd(raw[i]) ? raw.slice(i + 1, i + 8).findIndex(odd) : -1;
    if (end >= 0 && /(^|[;,\t|])\s*"[^"]*$/.test(raw[i])) { out.push(raw.slice(i, i + end + 2).join(' ')); i += end + 1; } else out.push(raw[i]);
  }
  const lines = out.filter(l => l.trim() !== '');
  if (/^"?sep=.?"?$/i.test(lines[0]?.trim())) lines.shift();
  const whole = lines.length > 1 && lines.every(l => /^".*"$/.test(l.trim()) && DELIMITERS.every(d => splitLine(l.trim(), d).length === 1));
  return whole ? lines.map(l => l.trim().slice(1, -1).replace(/""/g, '"')) : lines;
}

// { headers, rows } — separator ; , | albo tabulator.
export function readCsv(text) {
  const lines = csvLines(text);
  if (!lines.length) return { headers: [], rows: [] };
  if (lines.some(l => /^(Trades|Dividends),Header,/.test(l))) {
    const rows = ibkrRows(lines.map(l => splitLine(l, ',')));
    if (rows) return { headers: COMMON_HEADERS, rows };
  }
  const top = lines.slice(0, 40).map(l => Math.max(...DELIMITERS.map(d => known(splitLine(l, d)))));
  const at = Math.max(...top) >= 3 ? top.indexOf(Math.max(...top)) : 0;
  const count = d => splitLine(lines[at], d).length;
  const delimiter = DELIMITERS.reduce((best, d) => (count(d) > count(best) ? d : best), ',');
  return table(lines.map(l => splitLine(l, delimiter)));
}

// { pole: indeks kolumny | null } — pierwsza pasująca kolumna wygrywa. Kolumny
// bez nazwy rozpoznajemy po zawartości: Bossa ma tak kupno/sprzedaż (K/S).
export function guessMapping(headers, rows = []) {
  const mapping = Object.fromEntries(OWN_FIELDS.map(f => [f, null]));
  const values = i => rows.map(r => r[i]).filter(Boolean);
  // Najpierw dokładne nazwy z listy, potem podobne — tylko dla pól, których jeszcze brakuje.
  for (const find of [exactField, looseField]) headers.forEach((h, i) => {
    const f = find(h);
    if (f && mapping[f] == null && !Object.values(mapping).includes(i)) mapping[f] = i;
  });
  // „Czas” obok „Data” ma samą godzinę: data to ta kolumna, w której są daty.
  const dated = i => { const v = values(i); return v.length > 0 && v.filter(x => parseDate(x)).length >= v.length / 2; };
  if (mapping.date != null && rows.length && !dated(mapping.date)) {
    const i = headers.findIndex((h, k) => fieldOf(h) === 'date' && dated(k));
    if (i >= 0) mapping.date = i;
  }
  // „Typ” bywa typem papieru albo zlecenia (akcja, limit): kupno i sprzedaż są wtedy w innej kolumnie.
  const traded = i => { const v = values(i); return v.some(x => ['BUY', 'SELL'].includes(mapType(x))) && v.filter(x => mapType(x)).length >= v.length / 2; };
  if (rows.length && (mapping.type == null || !values(mapping.type).some(x => mapType(x)))) {
    const i = headers.findIndex((h, k) => !Object.entries(mapping).some(([f, at]) => at === k && f !== 'type') && traded(k));
    if (i >= 0) mapping.type = i;
  }
  // Historia zleceń: liczy się to, co wykonano, a nie to, co zlecono.
  const done = headers.findIndex((h, i) => /^(ilosc|liczba|wolumen|quantity|qty|filled|executed)\b/.test(plainHeader(h)) && /wykon|zrealiz|filled|executed/.test(plainHeader(h)) && values(i).some(x => parseNumber(x) > 0));
  if (done >= 0) mapping.qty = done;
  // Historia z kolumną kupno/sprzedaż ma też datę, choćby pod nietypową nazwą.
  if (mapping.date == null && mapping.type != null && values(mapping.type).some(x => mapType(x) === 'SELL')) {
    const i = headers.findIndex((h, k) => !Object.values(mapping).includes(k) && dated(k));
    if (i >= 0) mapping.date = i;
  }
  const avg = headers.findIndex(h => AVG_PRICE.test(normHeader(h)));
  if (avg >= 0 && mapping.date == null) mapping.price = avg;
  if (mapping.type == null) {
    const isSide = i => { const v = rows.map(r => r[i]).filter(Boolean); return v.length > 0 && v.every(x => /^[KS]$/i.test(x)); };
    const i = headers.findIndex((h, k) => /^-?$/.test(normHeader(h)) && isSide(k));
    if (i >= 0) mapping.type = i;
  }
  return mapping;
}

// „1 234,56", „1,234.56", „$12.30", „USD 12.30", „-5", „−5", „(5.00)" → liczba; NaN, gdy brak.
export function parseNumber(raw) {
  const text = String(raw ?? '').trim();
  let s = text.replace(/\u2212/g, '-').replace(/[^\d,.-]/g, '');
  if (!/\d/.test(s)) return NaN;
  if (/^\(.*\)$/.test(text)) s = `-${s}`;                       // księgowy zapis kwoty ujemnej
  if (/^-?\d{1,3}([.,])\d{3}(\1\d{3})+$/.test(s)) s = s.replace(/[.,]/g, '');   // „1,234,567"
  const lastComma = s.lastIndexOf(','), lastDot = s.lastIndexOf('.');
  if (lastComma > lastDot) s = s.replace(/\./g, '').replace(',', '.');
  else s = s.replace(/,/g, '');
  return parseFloat(s);
}

// Waluta wpisana razem z kwotą.
const CURRENCY_SIGNS = { zł: 'PLN', '€': 'EUR', $: 'USD', '£': 'GBP' };
const currencyIn = text => { const m = /(?:^|[\s\d])(PLN|USD|EUR|GBP|GBX|CHF|CZK|SEK|NOK|DKK|HUF|CAD|JPY)(?![A-Z])|(zł|[€$£])/i.exec(String(text)); return m ? m[1] ?? CURRENCY_SIGNS[m[2].toLowerCase()] : ''; };

// Data → YYYY-MM-DD. Zapis z kropkami/ukośnikami czytamy jako dzień-miesiąc
// (jak w polskich wyciągach), chyba że druga liczba nie może być miesiącem
// albo cały plik jest amerykański (monthFirst).
const MONTHS = [['jan', 'sty'], ['feb', 'lut'], ['mar'], ['apr', 'kwi'], ['may', 'maj'], ['jun', 'cze'], ['jul', 'lip'], ['aug', 'sie'], ['sep', 'wrz'], ['oct', 'paź'], ['nov', 'lis'], ['dec', 'gru']];
export function parseDate(raw, monthFirst = false) {
  const s = String(raw ?? '').trim();
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = s.match(/^(20\d{2})(\d{2})(\d{2})(?!\d)/);       // „20260305” z raportu Flex
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/^(\d{1,2})[-. ]+([a-ząćęłńóśźż]{3})[a-ząćęłńóśźż]*[-., ]+(\d{4})/i);       // „02-Apr-2025”, „2 kwietnia 2025”
  if (!m && (m = s.match(/^([a-z]{3})[a-z]*\.? (\d{1,2}),? (\d{4})/i))) m = [m[0], m[2], m[1], m[3]];       // „Apr 2, 2025”
  const month = m ? MONTHS.map(list => list.includes(m[2].toLowerCase())).indexOf(true) + 1 : 0;
  if (month) return `${m[3]}-${String(month).padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  if (/^[34]\d{4}([.,]\d+)?$/.test(s) || /^5[0-4]\d{3}([.,]\d+)?$/.test(s)) return excelSerialToISO(Math.floor(parseFloat(s)));       // data z Excela jako liczba dni
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2})(?!\d)/);       // „14.01.26”
  if (m) return parseDate(`${m[1]}.${m[2]}.20${m[3]}`, monthFirst);
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/);
  if (m) {
    let [d, mo] = [+m[1], +m[2]];
    if (d <= 12 && (monthFirst || mo > 12)) [d, mo] = [mo, d];
    return `${m[3]}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }
  return '';
}

// Opis operacji z wyciągu → typ; CASH_IN/CASH_OUT to wpłata/wypłata.
// INTEREST i FEE też zmieniają samą gotówkę, ale to nie wpłaty (`kind`, jak z XTB).
// null — operacja, której nie importujemy (np. przewalutowania).
export function mapType(raw) {
  const s = String(raw ?? '').trim().toLowerCase();
  if (!s) return 'BUY';
  if (/withdraw|wypłat|wyplat|cash out/.test(s)) return 'CASH_OUT';
  if (/deposit|top-?up|wpłat|wplat|cash in/.test(s)) return 'CASH_IN';
  if (/^stock split|^split$/.test(s)) return 'SPLIT';
  if (/divid|dywid|^div$/.test(s)) return 'DIV';
  if (/sell|sprzeda|\bsold\b|^zbyci|^s$/.test(s)) return 'SELL';
  if (/buy|kupn|zakup|purchase|\bbought\b|^kup$|^nabyci|^k$|^b$/.test(s)) return 'BUY';
  if (s === 'cash' || s === 'gotówka' || s === 'gotowka') return 'CASH';
  if (/interest|odset/.test(s)) return 'INTEREST';
  if (/\bfees?\b|opłat|oplat|prowizj/.test(s)) return 'FEE';
  return null;
}

// Spółka z wiersza bez pewnego tickera: { key, name, isin, currency, symbol } — okno
// importu pyta o ticker i podaje odpowiedzi w `symbols` ({ key: symbol }).
// Wiersze → transakcje. Zwraca { valid, skippedCount, skippedTypes, unresolved }; pominięte to wiersze
// bez symbolu (poza gotówką), bez ceny/kwoty albo z operacją spoza listy.
export function rowsToTransactions(rows, mapping, makeId = () => Math.random().toString(36).slice(2, 10), symbols = {}) {
  const raw = (row, f) => { const v = mapping[f] == null ? '' : row[mapping[f]] ?? ''; return (/urrency/.test(f) && CURRENCY_SIGNS[v.toLowerCase()]) || v; };      // „zł” i „€” w kolumnie waluty
  // Bez kolumny z walutą zostaje ta wpisana przy kwocie: „35,20 zł”, „$12.30”.
  const cell = mapping.currency != null || mapping.totalCurrency != null ? raw : (row, f) => (f === 'currency' ? currencyIn(raw(row, 'price')) || currencyIn(raw(row, 'total')) : raw(row, f));
  // Bez kolumny kupno/sprzedaż mówi o tym znak kwoty: minus to zakup, plus sprzedaż.
  const totals = mapping.type == null ? rows.filter(r => parseNumber(raw(r, 'qty')) > 0).map(r => parseNumber(raw(r, 'total'))) : [];
  const signedTotals = totals.some(v => v < 0) && !rows.some(r => parseNumber(raw(r, 'qty')) < 0);
  const own = mapping.extra != null;
  const valid = [];
  let skippedCount = 0;
  const skippedTypes = new Map();   // operacja z pliku, której nie importujemy → liczba wierszy
  // Choć jedna data „10/17/2026" znaczy, że w całym pliku miesiąc jest pierwszy.
  const monthFirst = rows.some(row => /^(0?[1-9]|1[0-2])[-/.](1[3-9]|2\d|3[01])[-/.]\d{4}/.test(String(cell(row, 'date')).trim()));
  const unresolved = new Map();
  // Ticker bez giełdy przy handlu w złotówkach to GPW („PKO” → PKO.WA). W dywidendach
  // złotówki nic nie mówią: biuro z rachunkiem w złotych przelicza też wypłaty z USA.
  const inPln = new Map();
  // Opłaty bez minusa w całym pliku to nadal opłaty; gdy są ze znakiem, plus to zwrot.
  const signedFees = rows.some(row => mapType(cell(row, 'type')) === 'FEE' && (parseNumber(cell(row, 'total')) < 0 || parseNumber(cell(row, 'price')) < 0));
  for (const row of rows) {
    const s = cell(row, 'symbol').toUpperCase(), type = mapType(cell(row, 'type'));
    if (s && (type === 'BUY' || type === 'SELL')) inPln.set(s, (inPln.get(s) ?? true) && (cell(row, 'currency') || cell(row, 'totalCurrency')).toUpperCase() === 'PLN');
  }
  for (const row of rows) {
    let type = mapType(cell(row, 'type'));
    let qty = parseNumber(cell(row, 'qty'));
    const total = parseNumber(cell(row, 'total'));
    let price = parseNumber(cell(row, 'price'));
    // Bez kolumny typu ujemna ilość to sprzedaż.
    if (mapping.type == null && (qty < 0 || (signedTotals && total > 0))) type = 'SELL';
    if (!type) {
      const raw = String(cell(row, 'type')).trim();
      skippedTypes.set(raw, (skippedTypes.get(raw) ?? 0) + 1);
      skippedCount++;
      continue;
    }
    qty = Math.abs(qty);

    let symbol = cell(row, 'symbol').toUpperCase();
    const isin = cell(row, 'isin').toUpperCase();
    const name = cell(row, 'name');
    const polish = isin.startsWith('PL') || (!isin && (cell(row, 'currency') || 'PLN').toUpperCase() === 'PLN');
    const suffix = venueSuffix(cell(row, 'exchange'));
    // W eksporcie z tej aplikacji symbole są już właściwe — bez zgadywania giełdy.
    if (!own) {
      // Biura podają skróconą nazwę z GPW; do trzech znaków to zarazem ticker.
      if (!symbol && polish) symbol = gpwTicker(name) ?? (/^\w{1,3}(\.\w+)?$/.test(name) ? name.toUpperCase() : '');
      if (symbol && !cell(row, 'symbol') && !symbol.includes('.') && suffix == null) symbol += '.WA';      // „PZU” bez kolumny z giełdą
      if (!symbol && /^[\w-]+\.[A-Z]{1,2}$/i.test(name)) symbol = name.toUpperCase();
      // Spółki z GPW bywają w wyciągach bez sufiksu giełdy (rozpoznajemy po ISIN).
      if (symbol && !symbol.includes('.') && (isin.startsWith('PL') || (/^[A-Z0-9]{1,5}$/.test(symbol) && inPln.get(symbol)))) symbol += '.WA';
      // Ticker bez końcówki, a giełda w osobnej kolumnie: SAP + Xetra → SAP.DE.
      if (/^[A-Z0-9]{1,6}$/.test(symbol) && suffix) symbol += suffix;
      // ETF z samym tickerem (Revolut, Trading 212): VUSA w euro → VUSA.DE.
      symbol = etfListing(symbol, (cell(row, 'currency') || cell(row, 'totalCurrency')).toUpperCase()) ?? symbol;
      // Zapis z kodem kraju (XTB): PKO.PL, AAPL.US, CSPX.UK.
      if (/\.(PL|US|UK|FR|NL|ES|IT)$/.test(symbol)) symbol = normalizeSymbol(symbol);
    }
    let currency = (cell(row, 'currency') || cell(row, 'totalCurrency') || (isin.startsWith('PL') || !symbol ? 'PLN' : brokerCurrency(symbol))).toUpperCase();

    if (isPence(cell(row, 'currency') || cell(row, 'totalCurrency'))) { currency = 'GBP'; price /= 100; }

    const kind = { INTEREST: 'interest', FEE: 'fee' }[type];
    const isCash = type === 'CASH' || type === 'CASH_IN' || type === 'CASH_OUT' || !!kind;
    if (isCash || type === 'DIV') {
      if (isNaN(price) || (type === 'DIV' && isNaN(qty) && !isNaN(total))) price = total;
      if (type === 'DIV' && mapping.price == null) qty = NaN;
    } else if (isNaN(price) && !isNaN(total) && qty > 0) {
      price = Math.abs(total) / qty;
    }
    if ((type === 'BUY' || type === 'SELL') && qty === 0) { skippedCount++; continue; }      // zlecenie bez wykonania
    const key = isin || name.toUpperCase() || symbol;
    const extra = readExtra(cell(row, 'extra'));
    if (type === 'SPLIT') { price = null; if (!(qty > 0) && !extra.ratio) { skippedCount++; continue; } }
    if (Number.isNaN(price) || (!isCash && !key)) { skippedCount++; continue; }
    // Sama nazwa albo ticker bez giełdy przy walucie spoza USA (VUAA w euro bywa
    // na pięciu giełdach) — bez notowań, dopóki nie wiadomo, o który chodzi. Giełda z USA w pliku
    // (pusta końcówka) wystarcza: dywidenda od NVDA wypłacona w euro to dalej NVDA.
    if (!isCash && (!symbol || (!own && suffix !== '' && !symbol.includes('.') && !['USD', 'PLN'].includes(currency)))) {
      if (!unresolved.has(key)) unresolved.set(key, { key, name, isin, currency: type === 'DIV' && isin.startsWith('US') ? 'USD' : currency, symbol, ...(suffix != null ? { suffix } : {}) });
      // Sama końcówka giełdy („.DE”) to nie ticker: wszystkie ETF-y z niej zlałyby się w jedną pozycję.
      symbol = /^\./.test(symbols[key] ?? '') ? '' : symbols[key] ?? '';
    }

    if (isCash && !/^[A-Z]{3}$/.test(currency)) { skippedCount++; continue; }      // np. „DOT (Polkadot)” z giełdy kryptowalut
    if (type === 'CASH_IN') price = Math.abs(price);
    else if (type === 'CASH_OUT') price = -Math.abs(price);
    else if (type === 'FEE') price = signedFees ? price : -Math.abs(price);
    else if (type !== 'CASH' && type !== 'INTEREST' && type !== 'SPLIT') price = Math.abs(price);

    const date = mapping.date == null ? localDate() : parseDate(cell(row, 'date'), monthFirst);
    if (!date) { skippedCount++; continue; }      // np. wiersz „Razem”
    // Trading 212: wartość w walucie rachunku — tyle naprawdę zeszło z konta albo na nie wpłynęło.
    const totalCur = cell(row, 'totalCurrency').toUpperCase(), ownTotal = totalCur && totalCur !== currency && !isNaN(total) && (type === 'BUY' || type === 'SELL');
    const fee = Math.abs(parseNumber(cell(row, 'fee')));
    let tax = Math.abs(parseNumber(cell(row, 'tax')));
    // Dywidenda wypłacona w walucie rachunku: na konto wpłynęło „Total”, a nie dolary z kolumny kursu.
    if (type === 'DIV' && totalCur && totalCur !== currency && total > 0) {
      const net = (qty || 1) * price - (tax > 0 ? tax : 0), k = net > 0 ? total / net : NaN;
      if (k > 0) { price *= k; tax *= k; currency = totalCur; }
    }
    valid.push({
      id: makeId(),
      date,
      type: isCash ? 'CASH' : type,
      symbol,
      qty: isCash || isNaN(qty) || qty === 0 ? null : qty,
      price,
      currency,
      note: (type === 'CASH_IN' || type === 'CASH_OUT' ? '' : cleanNote(cell(row, 'note'))) || (kind ? String(cell(row, 'type')).trim() : ''),
      ...(kind ? { kind } : {}),
      ...(type === 'SPLIT' ? splitOf(cell(row, 'type')) : {}),
      ...(!isCash && !symbol ? { missing: name || isin } : {}),
      ...(!isCash && type !== 'DIV' && type !== 'SPLIT' && fee > 0 ? { fee } : {}),
      ...(type === 'DIV' && tax > 0 ? { tax } : {}),
      ...(ownTotal ? { cashAmount: type === 'BUY' ? -Math.abs(total) : Math.abs(total), cashCurrency: totalCur } : {}),
      ...extra,
    });
  }
  for (const [type, n] of splitRatios(valid)) { skippedTypes.set(type, n); skippedCount += n; }
  return { valid, skippedCount, skippedTypes: [...skippedTypes].map(([type, n]) => ({ type, n })), unresolved: [...unresolved.values()] };
}

// „kind=cfd; overridePL=-12.5” z naszego eksportu → { kind: 'cfd', overridePL: -12.5 }.
function readExtra(text) {
  const out = {};
  for (const part of text.split(';')) {
    const [k, v] = part.split('=').map(x => x.trim());
    if (EXTRA_FIELDS.includes(k) && v) out[k] = v === 'true' ? true : k !== 'position' && !isNaN(v) ? Number(v) : v;
  }
  return out;
}

const splitOf = text => { const m = /(\d+):(\d+)/.exec(text); return m ? { ratio: m[1] / m[2], qty: null } : {}; };

// Podział akcji z Revoluta: plik podaje ilość, a nie stosunek — raz łączną po podziale, raz dodane akcje.
// Rozstrzyga cena przed podziałem i po nim, a bez późniejszej transakcji liczymy ją jako łączną.
// Dopisuje `ratio`; podział spółki, której w pliku nie kupiono, usuwa z listy. → [[operacja, ile usunięto]]
function splitRatios(valid) {
  const splits = valid.filter(t => t.type === 'SPLIT' && !t.ratio);
  if (!splits.length) return [];
  const order = { SPLIT: 0, BUY: 1, SELL: 2 }, trades = valid.filter(t => t.type in order && t.symbol)
    .map((t, i) => [t, i]).sort(([a, i], [b, j]) => a.date.localeCompare(b.date) || order[a.type] - order[b.type] || i - j).map(([t]) => t);
  let lost = 0;
  for (const s of splits) {
    const mine = trades.filter(t => t.symbol === s.symbol), at = mine.indexOf(s);
    let held = 0, before = null;
    for (const t of mine.slice(0, at)) {
      if (t.type === 'SPLIT') { held *= t.ratio ?? 1; before = before && t.ratio ? before / t.ratio : before; continue; }
      held += t.type === 'BUY' ? t.qty : -t.qty; before = t.price;
    }
    const after = mine.slice(at + 1).find(t => t.type !== 'SPLIT')?.price;
    if (!(held > 1e-9)) { valid.splice(valid.indexOf(s), 1); lost++; continue; }
    const total = s.qty / held, added = 1 + total, off = r => Math.abs(Math.log(before / after / r));
    s.ratio = after > 0 && off(added) < off(total) ? added : total;
    // Ułamki akcji zaokrąglone w pliku: 3,0002 to podział 3:1.
    const whole = s.ratio >= 1 ? Math.round(s.ratio) : 1 / Math.round(1 / s.ratio);
    if (Math.abs(s.ratio / whole - 1) < 0.01) s.ratio = whole;
    s.qty = null;
  }
  return lost ? [['STOCK SPLIT', lost]] : [];
}

export function parseTransactionsCsv(text, makeId) {
  const { headers, rows } = readCsv(text);
  return rowsToTransactions(rows, guessMapping(headers, rows), makeId);
}
