// Jeden odczyt dla wszystkich plików importu. Rodzaj rozpoznajemy po zawartości,
// nie po nazwie: użytkownik nie musi wiedzieć, czy ma „Open Positions”, czy historię.
//
//   { name, kind: 'xtb', type, transactions, skipped, errors }   — historia z XTB
//   { name, kind: 'open', lots }                                 — otwarte pozycje z XTB
//   { name, kind: 'table', headers, rows, mapping }              — tabela z innego biura albo własna
//   { name, kind: 'statement', transactions, date, currency }    — zestawienie XTB z PDF albo zdjęcia
//   { name, kind: 'error', error }                               — klucz tłumaczenia
import { brokerCsvRows, parseBrokerRows } from './brokerImport.js';
import { decodeCsv } from './csvBrokers.js';
import { xtbOpenPositions } from './holdingsImport.js';
import { isMarkup, markupSheets, readXls } from './oldExcel.js';
import { readSheets } from './spreadsheet.js';
import { CSV_FIELDS, guessMapping, readCsv, readRows, rowsToTransactions } from './transactionsCsv.js';

const newId = () => Math.random().toString(36).slice(2, 10);

// Pierwsze bajty mówią prawdę także wtedy, gdy telefon zgubi rozszerzenie.
export function fileType(bytes) {
  const at = (...sig) => sig.every((b, i) => bytes[i] === b);
  if (at(0x50, 0x4b, 0x03, 0x04)) return 'xlsx';         // całe cztery: „PKO.WA;…” też zaczyna się od PK
  if (at(0xd0, 0xcf, 0x11, 0xe0)) return 'xls';
  if (at(0x25, 0x50, 0x44, 0x46)) return 'pdf';
  if (at(0x89, 0x50, 0x4e, 0x47) || at(0xff, 0xd8, 0xff)) return 'image';
  return 'text';
}

const tableSource = (name, { headers, rows }) => {
  if (headers.length < 2 || !rows.length) return null;
  return { name, kind: 'table', headers, rows, mapping: guessMapping(headers, rows) };
};

/** Arkusze [{ name, rows }] → źródła. */
export function readSheetSources(fileName, sheets, accountCurrency) {
  // Wyciąg z eToro ma też arkusze z podsumowaniami; cała historia jest w „Account Activity”.
  sheets = sheets.filter(s => !sheets.some(x => /^account activity$/i.test(x.name)) || /^account activity$/i.test(s.name));
  const out = [], label = s => (sheets.length > 1 && s ? `${fileName} · ${s}` : fileName);
  for (const { name, rows } of sheets) {
    if (rows.length < 2) continue;
    const lots = xtbOpenPositions([{ name, rows }]);
    if (lots.length) { out.push({ name: label(name), kind: 'open', lots }); continue; }
    const r = parseBrokerRows(rows, accountCurrency);
    if (r.type === 'closed_positions' || r.type === 'cash_operations') out.push({ name: label(name), kind: 'xtb', ...r });
  }
  if (out.length) return out;
  const tables = sheets.map(({ name, rows }) => tableSource(label(name), readRows(rows))).filter(s => s && CSV_FIELDS.filter(f => s.mapping[f] != null).length >= 2);
  // Obok historii bywają arkusze z podsumowaniem: bez ilości, kwoty i daty nic z nich nie wynika.
  const useful = tables.filter(s => s.mapping.qty != null || (s.mapping.date != null && s.mapping.total != null));
  if (useful.length) return useful;
  return tables.length ? tables : [{ name: fileName, kind: 'error', error: 'imp_no_data' }];
}

/** Tekst CSV (także wklejony) → źródła. */
export function readTextSources(name, text, accountCurrency) {
  const rows = brokerCsvRows(text);
  if (rows) {
    const r = parseBrokerRows(rows, accountCurrency);
    if (r.type === 'closed_positions' || r.type === 'cash_operations') return [{ name, kind: 'xtb', ...r }];
    const lots = r.type === 'open_positions' ? xtbOpenPositions([{ name: 'OPEN POSITION', rows }]) : [];
    if (lots.length) return [{ name, kind: 'open', lots }];
  }
  const t = tableSource(name, readCsv(text));
  return [t ?? { name, kind: 'error', error: 'imp_no_data' }];
}

export async function readImportFile(file, accountCurrency, onStatus = () => {}) {
  try {
    const buffer = await file.arrayBuffer(), type = fileType(new Uint8Array(buffer));
    if (type === 'xls') {
      let sheets = null;
      try { sheets = readXls(new Uint8Array(buffer)); } catch { /* uszkodzony albo na hasło: komunikat niżej */ }
      return sheets ? readSheetSources(file.name, sheets, accountCurrency) : [{ name: file.name, kind: 'error', error: 'bi_xls_unsupported' }];
    }
    if (type === 'xlsx') return readSheetSources(file.name, await readSheets(file), accountCurrency);
    if (type === 'text') {
      const text = decodeCsv(buffer);
      return isMarkup(text) ? readSheetSources(file.name, markupSheets(text), accountCurrency) : readTextSources(file.name, text, accountCurrency);
    }
    const { parsePdf, parseImage } = await import('./snapshotImport.js');
    if (type === 'image') onStatus('si_ocr_loading');
    const r = type === 'pdf' ? await parsePdf(buffer) : await parseImage(file);
    if (!r.positions.length) return [{ name: file.name, kind: 'error', error: 'si_no_positions' }];
    return [{ name: file.name, kind: 'statement', date: r.statementDate, currency: r.currency, transactions: r.positions.map(p => ({
      id: newId(), type: 'BUY', symbol: p.symbol, qty: p.qty, price: p.price, currency: p.currency, date: r.statementDate, note: `Snapshot ${r.statementDate}`, fromSnapshot: true,
    })) }];
  } catch (e) {
    return [{ name: file.name, kind: 'error', error: 'bi_read_failed', detail: e.message }];
  }
}

// Tabela bez kolumny z datą to lista pozycji (stan), a nie historia.
export const isPositionList = mapping => mapping.date == null;

/** Tabela z dopasowanymi kolumnami → { transactions, lots, skippedCount, skippedTypes, unresolved, missing }. */
export function readTableSource({ rows, mapping }, symbols) {
  const r = rowsToTransactions(rows, mapping, undefined, symbols);
  let list = r.valid.filter(t => !t.missing);
  // Biura podają zwykle najnowsze na górze; import potrzebuje kolejności zdarzeń.
  if (list.length > 1 && list[0].date > list.at(-1).date) list = list.reverse();
  const out = { ...r, missing: r.valid.length - list.length, transactions: list, lots: [] };
  if (!isPositionList(mapping)) return out;
  // Sprzedaże to historia: bez daty nie wolno jej wziąć za stan portfela.
  if (list.some(t => t.type === 'SELL')) return { ...out, transactions: [], noDate: true };
  return { ...out, transactions: [], lots: list.filter(t => t.type === 'BUY' && t.qty > 0).map(t => ({ id: t.id, symbol: t.symbol, qty: t.qty, avgPrice: t.price, currency: t.currency, date: t.date, name: '' })) };
}
