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
const fieldOf = h => HEADER_FIELD[normHeader(h)];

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
// Zlecenia odrzucone i transakcje unieważnione zostają w pliku ze swoim stanem (PKO BP).
const CANCELLED = /^(unieważn|anulow|odrzuc|cancel|reject)/i;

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
  return common ? { headers: COMMON_HEADERS, rows: common } : mbankRows(headers, rows) ?? bossaRows(headers, rows) ?? moreBrokerRows(headers, rows) ?? { headers, rows };
}

// Arkusz Excela (tablica wierszy) → { headers, rows } jak z CSV. Daty w Excelu bywają liczbą dni.
export function readRows(sheet) {
  const lines = sheet.map(r => r.map(c => String(c ?? '').trim())).filter(r => r.some(Boolean));
  if (!lines.length) return { headers: [], rows: [] };
  const out = table(lines), dates = out.headers.map((h, i) => (fieldOf(h) === 'date' ? i : -1)).filter(i => i >= 0);
  return { ...out, rows: out.rows.map(r => r.map((c, i) => (dates.includes(i) && /^\d{5}(\.\d+)?$/.test(c) ? excelSerialToISO(Math.floor(c)) : c))) };
}

// { headers, rows } — separator ; , albo tabulator.
export function readCsv(text) {
  const lines = String(text ?? '').replace(/^\uFEFF/, '').split(/\r?\n/).filter(l => l.trim() !== '');
  if (!lines.length) return { headers: [], rows: [] };
  if (lines.some(l => /^(Trades|Dividends),Header,/.test(l))) {
    const rows = ibkrRows(lines.map(l => splitLine(l, ',')));
    if (rows) return { headers: COMMON_HEADERS, rows };
  }
  const top = lines.slice(0, 40).map(l => Math.max(...[';', '\t', ','].map(d => known(splitLine(l, d)))));
  const at = Math.max(...top) >= 3 ? top.indexOf(Math.max(...top)) : 0;
  const count = d => splitLine(lines[at], d).length;
  const delimiter = [';', '\t', ','].reduce((best, d) => (count(d) > count(best) ? d : best), ',');
  return table(lines.map(l => splitLine(l, delimiter)));
}

// { pole: indeks kolumny | null } — pierwsza pasująca kolumna wygrywa. Kolumny
// bez nazwy rozpoznajemy po zawartości: Bossa ma tak kupno/sprzedaż (K/S).
export function guessMapping(headers, rows = []) {
  const mapping = Object.fromEntries(OWN_FIELDS.map(f => [f, null]));
  headers.forEach((h, i) => {
    const f = fieldOf(h);
    if (f && mapping[f] == null) mapping[f] = i;
  });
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

// Data → YYYY-MM-DD. Zapis z kropkami/ukośnikami czytamy jako dzień-miesiąc
// (jak w polskich wyciągach), chyba że druga liczba nie może być miesiącem
// albo cały plik jest amerykański (monthFirst).
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
export function parseDate(raw, monthFirst = false) {
  const s = String(raw ?? '').trim();
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = s.match(/^(20\d{2})(\d{2})(\d{2})(?!\d)/);       // „20260305” z raportu Flex
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/^(\d{1,2})[- ]([a-z]{3})[a-z]*[- ](\d{4})/i);       // „02-Apr-2025” z Saxo
  if (m && MONTHS.includes(m[2].toLowerCase())) return `${m[3]}-${String(MONTHS.indexOf(m[2].toLowerCase()) + 1).padStart(2, '0')}-${m[1].padStart(2, '0')}`;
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
  if (/sell|sprzeda|^s$/.test(s)) return 'SELL';
  if (/buy|kupn|zakup|purchase|^k$|^b$/.test(s)) return 'BUY';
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
  const cell = (row, f) => (mapping[f] == null ? '' : row[mapping[f]] ?? '');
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
    if (mapping.type == null && qty < 0) type = 'SELL';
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
