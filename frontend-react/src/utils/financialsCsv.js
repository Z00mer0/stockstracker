// Import sprawozdań z CSV (zakładka Finanse): pierwsza kolumna — nazwa
// wskaźnika, kolejne — lata albo kwartały, kwoty w milionach.

function parseLine(line) {
  const out = []; let cur = '', q = false;
  for (const ch of line) {
    if (ch === '"') q = !q;
    else if (ch === ',' && !q) { out.push(cur); cur = ''; }
    else cur += ch;
  }
  out.push(cur);
  return out;
}

export function labelToDate(label) {
  const l = label.trim();
  if (/^\d{4}$/.test(l)) return `${l}-12-31`;
  const m = l.match(/Q([1-4])\s*[`']?(\d{2,4})/i);
  if (!m) return null;
  const q = Number(m[1]), year = m[2].length === 2 ? `20${m[2]}` : m[2];
  return `${year}-${['03', '06', '09', '12'][q - 1]}-${['31', '30', '30', '31'][q - 1]}`;
}

// EBITDA przed EBIT: „ebitda” zawiera „ebit” i trafiała do zysku operacyjnego.
const FIELDS = [
  ['revenue',                ['revenue', 'przychody', 'sales']],
  ['grossProfit',            ['gross profit', 'zysk brutto']],
  ['operatingCost',          ['operating expense', 'operating cost', 'koszty oper', 'opex']],
  ['ebitda',                 ['ebitda']],
  ['operatingIncome',        ['operating income', 'operating profit', 'ebit', 'zysk oper']],
  ['netIncome',              ['net income', 'zysk netto', 'net profit', 'net earnings']],
  ['sharesOutstandingPer',   ['shares outstanding', 'liczba akcji']],
  ['totalCurrentAssets',     ['total current assets', 'aktywa obrotowe', 'current assets']],
  ['totalAssets',            ['total assets', 'aktywa ogółem', 'aktywa razem']],
  ['totalCurrentLiabilities', ['total current liabilities', 'zobowiązania bieżące', 'current liabilities']],
  ['totalLiabilities',       ['total liabilities', 'zobowiązania ogółem', 'zobowiązania']],
  ['equity',                 ['total equity', 'stockholders equity', 'shareholders equity', 'kapitał własny']],
  ['totalDebt',              ['total debt', 'dług całkowity']],
  ['cashAndEquivalents',     ['cash and equiv', 'cash & equiv', 'cash and cash equiv', 'gotówka']],
  ['netDebt',                ['net debt', 'dług netto']],
  ['operatingCashFlow',      ['cash from operations', 'operating cash flow', 'cfo', 'cash flows from operating']],
  ['capex',                  ['capex', 'capital expenditure']],
  ['cashFromFinancing',      ['cash from financing', 'financing activities', 'cash flows from financing']],
  ['fcf',                    ['levered free cash flow', 'free cash flow', 'fcf']],
  ['shareRepurchases',       ['share repurchases', 'buyback', 'skup akcji']],
];
// „Cost of Revenues”, „Revenue Growth”, „Net Income Margin”, „… per share” to inne wskaźniki.
const OTHER = /^(cost of|koszt)|growth|dynamika|margin|marża|per share|na akcję|%|liabilities (and|&)/;

export function csvField(name) {
  const l = name.toLowerCase().trim();
  if (OTHER.test(l) && !/koszty oper/.test(l)) return null;
  return FIELDS.find(([, keys]) => keys.some(k => l.includes(k)))?.[0] ?? null;
}

// „1,234.5”, „1 234,5”, „(12.3)” → kwota w jednostkach (z milionów).
export function csvNumber(str) {
  const raw = String(str ?? '').trim();
  const negative = /^\(.*\)$/.test(raw);
  let s = raw.replace(/[\s\u00a0]/g, '').replace('−', '-');
  if (/,\d{1,2}\)?$/.test(s) && !s.includes('.')) s = s.replace(',', '.');
  const n = parseFloat(s.replace(/,/g, '').replace(/[^0-9.-]/g, ''));
  return Number.isNaN(n) ? null : Math.round((negative ? -Math.abs(n) : n) * 1e6);
}

/** Tekst CSV → dane jak z /api/financials. Rzuca kod błędu (klucz tłumaczenia). */
export function parseFinancialsCsv(text, currency) {
  const lines = text.split(/\r?\n/).filter(l => l.trim());
  if (lines.length < 2) throw new Error('fin_csv_too_few_rows');
  const header = parseLine(lines[0]).slice(1).map(l => l.trim());
  // „LTM” i puste nagłówki nie są okresem
  const cols = header.map((label, i) => ({ label, i, date: labelToDate(label) })).filter(c => c.date);
  if (!cols.length) throw new Error('fin_csv_no_columns');
  const quarterly = cols.some(c => /Q[1-4]/i.test(c.label));
  const periods = cols.map(({ label, date }) => ({ label, date }));
  for (const line of lines.slice(1)) {
    const row = parseLine(line);
    const field = csvField(row[0] ?? '');
    if (!field) continue;
    cols.forEach((c, k) => { periods[k][field] ??= csvNumber(row[c.i + 1]); });
  }
  periods.sort((a, b) => b.date.localeCompare(a.date));
  for (const p of periods) {
    if (p.revenue > 0 && p.grossProfit != null) p.grossMargin = p.grossProfit / p.revenue;
    if (p.revenue > 0 && p.ebitda != null) p.ebitdaMargin = p.ebitda / p.revenue;
    if (p.fcf == null && p.operatingCashFlow != null && p.capex != null) p.fcf = p.operatingCashFlow - Math.abs(p.capex);
    // r/r: ten sam okres rok wcześniej, nie poprzednia kolumna (kwartał do kwartału)
    const before = periods.find(q => q.date === `${Number(p.date.slice(0, 4)) - 1}${p.date.slice(4)}`)?.revenue;
    if (p.revenue != null && before > 0) p.revenueGrowthYoY = p.revenue / before - 1;
  }
  return {
    periods, currency, period: quarterly ? 'quarterly' : 'annual',
    valuation: { sharesOutstanding: periods.find(p => p.sharesOutstandingPer != null)?.sharesOutstandingPer ?? null },
  };
}
