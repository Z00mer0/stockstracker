import { formatDate, formatNumber } from './format.js';
import { normalizeType } from './transactions.js';

const TYPE_KEY = { BUY: 'type_buy', SELL: 'type_sell', DIV: 'type_div', CASH: 'type_cash' };
const num = (v, locale) => formatNumber(v, Number.isInteger(Number(v)) ? 0 : 2, locale);

// Jeden wpis historii zmian słowami, np. „Kupno PKO.WA · 10 × 50 PLN · 02.01.2026”.
export function describeItem({ kind, item }, t, locale) {
  if (kind === 'tx') {
    const type = normalizeType(item.type);
    const what = [TYPE_KEY[type] ? t(TYPE_KEY[type]) : item.type, item.symbol].filter(Boolean).join(' ');
    const amount = item.price == null ? null : `${item.qty != null ? `${num(item.qty, locale)} × ` : ''}${num(item.price, locale)} ${item.currency ?? ''}`.trim();
    return [what, amount, item.date && formatDate(item.date, locale)].filter(Boolean).join(' · ');
  }
  if (kind === 'holding') return [item.symbol, item.qty != null && `${num(item.qty, locale)} × ${num(item.avgPrice ?? 0, locale)} ${item.currency ?? ''}`.trim()].filter(Boolean).join(' · ');
  if (kind === 'cash') return `${t('type_cash')} · ${num(item.amount ?? 0, locale)} ${item.currency}`;
  if (kind === 'bond') return [item.name, item.count != null && `${num(item.count, locale)} ${t('chg_pcs')}`].filter(Boolean).join(' · ');
  return [item.name, item.value != null && `${num(item.value, locale)} ${item.currency ?? ''}`.trim()].filter(Boolean).join(' · ');
}

const FIELD_KEY = { qty: 'col_qty', price: 'price_label', date: 'col_date', type: 'col_type', symbol: 'col_symbol', currency: 'col_currency', note: 'col_note', avgPrice: 'chg_f_avg', fee: 'chg_f_fee', tax: 'chg_f_tax', count: 'col_qty', value: 'col_value', amount: 'col_value', name: 'col_name', closedOn: 'rdm_date' };

// Co było przed zmianą: „Cena: 50 → 55”.
export function describeEdit({ item, was }, t, locale) {
  const show = v => (v == null || v === '' ? '—' : typeof v === 'number' ? num(v, locale) : /^\d{4}-\d{2}-\d{2}$/.test(v) ? formatDate(v, locale) : String(v));
  return Object.entries(was ?? {}).map(([k, v]) => `${t(FIELD_KEY[k] ?? 'chg_f_other')}: ${show(v)} → ${show(item[k])}`).join(', ');
}
