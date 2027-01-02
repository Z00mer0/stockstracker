import { localDate } from './localDate.js';
// Eksport pozycji, transakcji i historii wartości do CSV / Excel — wspólny
// dla Portfela i Transakcji. Wcześniej prawie identyczne bloki pobierania
// CSV siedziały osobno w obu stronach; tu jest jeden.

const stamp = () => localDate();

// Tekst zaczynający się jak formuła (np. opis wpisany przez osobę z dostępem) Excel by wykonał; apostrof robi z niego zwykły tekst.
const plain = v => (typeof v === 'string' && /^[=+\-@\t\r]/.test(v) && Number.isNaN(Number(v)) ? `'${v}` : String(v));

// Tekst CSV: każda komórka w cudzysłowie, cudzysłowy w treści podwojone.
export function toCsv(headers, rows) {
  return [headers, ...rows].map(r => r.map(v => `"${plain(v).replace(/"/g, '""')}"`).join(',')).join('\n');
}

function downloadCsv(headers, rows, fileName) {
  const csv = toCsv(headers, rows);
  // BOM na początku, żeby Excel otworzył polskie znaki poprawnie.
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = fileName; a.click();
  URL.revokeObjectURL(url);
}

// Ładowane dopiero przy kliknięciu „eksportuj" — samo wejście do portfela
// nie ma po co ciągnąć generatora arkuszy.
async function downloadXlsx(headers, rows, sheetName, fileName) {
  const { default: writeXlsxFile } = await import('write-excel-file/browser');
  // Biblioteka oczekuje komórek jako obiektów z jawnym typem. Nagłówki idą
  // pogrubione, a wartości rozdzielamy na liczby i tekst — bez tego liczby
  // wylądowałyby w arkuszu jako napisy i nie dałoby się na nich liczyć.
  const data = [
    headers.map(h => ({ value: String(h), fontWeight: 'bold', type: String })),
    ...rows.map(r => r.map(cell =>
      typeof cell === 'number' && Number.isFinite(cell)
        ? { value: cell, type: Number }
        : { value: cell === '' || cell == null ? null : String(cell), type: String }
    )),
  ];
  await writeXlsxFile(data, { fileName, sheet: sheetName });
}

function save(format, headers, rows, sheetName, baseName) {
  const name = `${baseName}_${stamp()}`;
  return format === 'xlsx'
    ? downloadXlsx(headers, rows, sheetName, `${name}.xlsx`)
    : downloadCsv(headers, rows, `${name}.csv`);
}

// W CSV liczby jako tekst z dwoma miejscami, w Excelu jako liczby.
const num2 = (v, xlsx) => (v == null ? '' : xlsx ? parseFloat(v.toFixed(2)) : v.toFixed(2));

// Kwoty w walucie portfela (fx: jej dzisiejszy kurs w złotych).
export function exportPositions(positions, t, format, currency = 'PLN', fx = 1) {
  const xlsx = format === 'xlsx';
  const headers = [t('col_symbol'), t('col_qty'), t('col_avg_price'), t('col_currency'), t('col_price'), ...['col_cost_pln', 'col_value_pln', 'col_pl_pln'].map(k => t(k).replace('PLN', currency)), t('col_pl_pct'), t('col_daily_chg')];
  const rows = positions.map(p => [
    p.symbol, p.qty ?? '', p.avgPrice ?? '', p.currency ?? '', p.price ?? '',
    ...[p.costPLN, p.valuePLN, p.plPLN].map(v => num2(v == null ? v : v / fx, xlsx)),
    p.costPLN > 0 && p.plPLN != null ? num2((p.plPLN / p.costPLN) * 100, xlsx) : '',
    num2(p.dailyChg, xlsx),
  ]);
  return save(format, headers, rows, 'Portfel', 'portfel');
}

// Reszta tego, co wpływa na liczby: rodzaj (CFD, odsetki, opłata), wynik CFD, podział akcji, kwota z konta.
// Bez niej odsetki wracałyby z pliku jako wpłata, a CFD jako zwykłe akcje. „kind=cfd; overridePL=-12.5”.
export const EXTRA_FIELDS = ['kind', 'overridePL', 'ratio', 'cashAmount', 'cashCurrency', 'costBasis', 'unitsDate', 'closedOn', 'skipCashAdjust', 'fromClosedPosition', 'position'];
const extras = tx => EXTRA_FIELDS.filter(f => tx[f] != null && tx[f] !== '').map(f => `${f}=${tx[f]}`).join('; ');

// Nagłówki i wiersze transakcji osobno od pobierania — test sprawdza, że
// to, co eksportujemy, da się z powrotem zaimportować (utils/transactionsCsv).
export function transactionHeaders(t) {
  return [t('col_date'), t('col_type'), 'Symbol', t('col_qty'), t('col_price'), t('col_currency'), t('col_note'), t('fee_label'), t('div_tax_label'), t('col_extra')];
}
export function transactionRows(transactions) {
  return transactions.map(tx => [
    tx.date ?? '', tx.type ?? '', tx.symbol ?? '',
    tx.qty != null ? tx.qty : '', tx.price != null ? tx.price : '',
    tx.currency ?? '', tx.note ?? '',
    tx.fee ?? '', tx.tax ?? '', extras(tx),
  ]);
}

export function exportTransactions(transactions, t, format) {
  return save(format, transactionHeaders(t), transactionRows(transactions), 'Transakcje', 'transakcje');
}

export function exportSnapshots(snapshots, t, format, currency = 'PLN', fx = 1) {
  const at = s => (currency === 'PLN' ? 1 : s.fx?.[currency] || fx), money = (s, v) => (v == null ? '' : Math.round(v / at(s) * 100) / 100);
  const headers = [t('col_date'), t('value_pln_header').replace('PLN', currency), t('invested_pln_header').replace('PLN', currency)];
  const rows = snapshots
    .slice()
    .sort((a, b) => a.date.localeCompare(b.date))
    .map(s => [s.date, money(s, s.total), money(s, s.invested)]);
  return save(format, headers, rows, 'Historia', 'historia');
}
