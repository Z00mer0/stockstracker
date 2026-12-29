import { parseNumber } from './transactionsCsv.js';

// Wpisany tekst → liczba zapisana z kropką, '' gdy to jeszcze nie liczba.
export function typedNumber(text) {
  const n = parseNumber(text);
  return isNaN(n) ? '' : String(n);
}

// Wartość do pokazania; bardzo małe liczby bez zapisu „1e-8", którego nie da się poprawiać.
export function numberText(value) {
  const s = String(value ?? '');
  return /e-/i.test(s) ? Number(s).toFixed(18).replace(/\.?0+$/, '') : s;
}
