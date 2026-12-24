// Import transakcji z pliku CSV (strona Transakcje) — z dowolnego biura.
//
// Kolumny dopasowujemy po nagłówkach (nasz eksport po polsku i angielsku,
// typowe nazwy z wyciągów biur: mBank, Bossa, Trading 212, DEGIRO, Revolut;
// Interactive Brokers przez ibkrRows), a okno importu
// pozwala każde dopasowanie poprawić ręcznie. Liczby „1 234,56", „$12.30",
// „USD 12.30" i daty „17.10.2026", „2026-10-17 14:30" są rozpoznawane.

import { COMMON_HEADERS, degiroRows, gpwTicker, ibkrRows } from './csvBrokers.js';

export const CSV_FIELDS = ['date', 'type', 'symbol', 'name', 'isin', 'qty', 'price', 'total', 'currency', 'totalCurrency', 'fee', 'tax', 'note'];

// Nagłówek (małe litery, bez cudzysłowów i podwójnych spacji) → pole.
const SYNONYMS = {
  date: ['data', 'date', 'time', 'czas', 'data transakcji', 'data operacji', 'trade date', 'date/time', 'datetime', 'czas transakcji', 'data zawarcia'],
  type: ['typ', 'type', 'action', 'rodzaj', 'operacja', 'transaction type', 'k/s', 'kierunek'],
  symbol: ['symbol', 'ticker'],
  name: ['papier', 'walor', 'instrument', 'product', 'produkt', 'nazwa', 'name', 'papier wartościowy'],
  isin: ['isin'],
  qty: ['ilość', 'ilosc', 'qty', 'quantity', 'no. of shares', 'shares', 'liczba', 'liczba akcji', 'wolumen'],
  price: ['cena', 'price', 'price / share', 'price per share', 'kurs', 'cena jednostkowa'],
  total: ['total', 'total amount', 'wartość', 'wartosc', 'amount', 'kwota', 'value'],
  currency: ['waluta', 'currency', 'currency (price / share)', 'waluta transakcji'],
  totalCurrency: ['currency (total)'],
  fee: ['prowizja', 'fee', 'fees', 'commission', 'charge amount', 'opłata', 'oplata'],
  tax: ['withholding tax', 'podatek', 'tax', 'podatek u źródła', 'podatek pobrany', 'tax withheld'],
  note: ['uwaga', 'notatka', 'note', 'notes', 'komentarz', 'comment', 'opis'],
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

// { headers, rows } — separator ; , albo tabulator. Nagłówek to wiersz z największą
// liczbą znanych kolumn: mBank i Bossa mają nad tabelą dane rachunku.
export function readCsv(text) {
  const lines = String(text ?? '').replace(/^\uFEFF/, '').split(/\r?\n/).filter(l => l.trim() !== '');
  if (!lines.length) return { headers: [], rows: [] };
  if (lines.some(l => /^(Trades|Dividends),Header,/.test(l))) {
    const rows = ibkrRows(lines.map(l => splitLine(l, ',')));
    if (rows) return { headers: COMMON_HEADERS, rows };
  }
  const known = l => Math.max(...[';', '\t', ','].map(d => new Set(splitLine(l, d).map(fieldOf).filter(Boolean)).size));
  const top = lines.slice(0, 40).map(known);
  const at = Math.max(...top) >= 3 ? top.indexOf(Math.max(...top)) : 0;
  const count = d => splitLine(lines[at], d).length;
  const delimiter = [';', '\t', ','].reduce((best, d) => (count(d) > count(best) ? d : best), ',');
  const headers = splitLine(lines[at], delimiter), rows = lines.slice(at + 1).map(l => splitLine(l, delimiter));
  const degiro = degiroRows(headers, rows);
  return degiro ? { headers: COMMON_HEADERS, rows: degiro } : { headers, rows };
}

// { pole: indeks kolumny | null } — pierwsza pasująca kolumna wygrywa. Kolumny
// bez nazwy rozpoznajemy po zawartości: Bossa ma tak kupno/sprzedaż (K/S).
export function guessMapping(headers, rows = []) {
  const mapping = Object.fromEntries(CSV_FIELDS.map(f => [f, null]));
  headers.forEach((h, i) => {
    const f = fieldOf(h);
    if (f && mapping[f] == null) mapping[f] = i;
  });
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
export function parseDate(raw, monthFirst = false) {
  const s = String(raw ?? '').trim();
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/);
  if (m) {
    let [d, mo] = [+m[1], +m[2]];
    if (d <= 12 && (monthFirst || mo > 12)) [d, mo] = [mo, d];
    return `${m[3]}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }
  return '';
}

// Opis operacji z wyciągu → typ; CASH_IN/CASH_OUT to wpłata/wypłata.
// null — operacja, której nie importujemy (opłaty, odsetki, przewalutowania).
export function mapType(raw) {
  const s = String(raw ?? '').trim().toLowerCase();
  if (!s) return 'BUY';
  if (/withdraw|wypłat|wyplat|cash out/.test(s)) return 'CASH_OUT';
  if (/deposit|top-?up|wpłat|wplat|cash in/.test(s)) return 'CASH_IN';
  if (/divid|dywid|^div$/.test(s)) return 'DIV';
  if (/sell|sprzeda|^s$/.test(s)) return 'SELL';
  if (/buy|kupn|zakup|purchase|^k$|^b$/.test(s)) return 'BUY';
  if (s === 'cash' || s === 'gotówka' || s === 'gotowka') return 'CASH';
  return null;
}

// Spółka z wiersza bez pewnego tickera: { key, name, isin, currency, symbol } — okno
// importu pyta o ticker i podaje odpowiedzi w `symbols` ({ key: symbol }).
// Wiersze → transakcje. Zwraca { valid, skippedCount, skippedTypes, unresolved }; pominięte to wiersze
// bez symbolu (poza gotówką), bez ceny/kwoty albo z operacją spoza listy.
export function rowsToTransactions(rows, mapping, makeId = () => Math.random().toString(36).slice(2, 10), symbols = {}) {
  const cell = (row, f) => (mapping[f] == null ? '' : row[mapping[f]] ?? '');
  const valid = [];
  let skippedCount = 0;
  const skippedTypes = new Map();   // operacja z pliku, której nie importujemy → liczba wierszy
  // Choć jedna data „10/17/2026" znaczy, że w całym pliku miesiąc jest pierwszy.
  const monthFirst = rows.some(row => /^(0?[1-9]|1[0-2])[-/.](1[3-9]|2\d|3[01])[-/.]\d{4}/.test(String(cell(row, 'date')).trim()));
  const unresolved = new Map();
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
    // Biura podają skróconą nazwę z GPW; do trzech znaków to zarazem ticker.
    if (!symbol && polish) symbol = gpwTicker(name) ?? (/^\w{1,3}(\.\w+)?$/.test(name) ? name.toUpperCase() : '');
    if (!symbol && /^[\w-]+\.[A-Z]{1,2}$/i.test(name)) symbol = name.toUpperCase();
    // Spółki z GPW bywają w wyciągach bez sufiksu giełdy (rozpoznajemy po ISIN).
    if (symbol && !symbol.includes('.') && isin.startsWith('PL')) symbol += '.WA';
    let currency = (cell(row, 'currency') || cell(row, 'totalCurrency') || (isin.startsWith('PL') ? 'PLN' : '') || 'PLN').toUpperCase();

    // Londyn podaje ceny w pensach.
    if (currency === 'GBX') { currency = 'GBP'; price /= 100; }

    const isCash = type === 'CASH' || type === 'CASH_IN' || type === 'CASH_OUT';
    if (isCash || type === 'DIV') {
      if (isNaN(price) || (type === 'DIV' && isNaN(qty) && !isNaN(total))) price = total;
      if (type === 'DIV' && mapping.price == null) qty = NaN;
    } else if (isNaN(price) && !isNaN(total) && qty > 0) {
      price = Math.abs(total) / qty;
    }
    const key = isin || name.toUpperCase() || symbol;
    if (isNaN(price) || (!isCash && !key)) { skippedCount++; continue; }
    // Sama nazwa albo ticker bez giełdy przy walucie spoza USA (VUAA w euro bywa
    // na pięciu giełdach) — bez notowań, dopóki nie wiadomo, o który chodzi.
    if (!isCash && (!symbol || (isin && !symbol.includes('.') && !['USD', 'PLN'].includes(currency)))) {
      if (!unresolved.has(key)) unresolved.set(key, { key, name, isin, currency, symbol });
      symbol = symbols[key] ?? '';
    }

    if (type === 'CASH_IN') price = Math.abs(price);
    else if (type === 'CASH_OUT') price = -Math.abs(price);
    else if (type !== 'CASH') price = Math.abs(price);

    const fee = Math.abs(parseNumber(cell(row, 'fee')));
    const tax = Math.abs(parseNumber(cell(row, 'tax')));
    valid.push({
      id: makeId(),
      date: parseDate(cell(row, 'date'), monthFirst) || cell(row, 'date'),
      type: isCash ? 'CASH' : type,
      symbol,
      qty: isCash || isNaN(qty) || qty === 0 ? null : qty,
      price,
      currency,
      note: cell(row, 'note'),
      ...(!isCash && !symbol ? { missing: name || isin } : {}),
      ...(!isCash && type !== 'DIV' && fee > 0 ? { fee } : {}),
      ...(type === 'DIV' && tax > 0 ? { tax } : {}),
    });
  }
  return { valid, skippedCount, skippedTypes: [...skippedTypes].map(([type, n]) => ({ type, n })), unresolved: [...unresolved.values()] };
}

export function parseTransactionsCsv(text, makeId) {
  const { headers, rows } = readCsv(text);
  return rowsToTransactions(rows, guessMapping(headers, rows), makeId);
}
