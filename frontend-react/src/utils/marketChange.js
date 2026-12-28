// Zmiana rynku w okresie, do porównania z portfelem: indeksy z dywidendami, w walucie portfela
// (portfel też liczy dywidendy). { sp500, wig20 } w %, null gdy brak notowań.
import { fetchPriceOnDate } from './priceOnDate.js';
import { wig20On } from './wig20.js';

const change = (a, b) => (a > 0 && b > 0 ? (b / a - 1) * 100 : null);

export async function marketChange(from, to, currency = 'PLN') {
  const price = (symbol, date) => fetchPriceOnDate(symbol, date).then(p => p?.price ?? null).catch(() => null);
  const rate = date => (currency === 'PLN' ? 1 : currency === 'USD' ? null : price(`${currency}PLN=X`, date));      // null: dolar, już pobrany
  const [s1, s2, u1, u2, w1, w2, c1, c2] = await Promise.all([
    price('^SP500TR', from), price('^SP500TR', to), price('USDPLN=X', from), price('USDPLN=X', to), wig20On(from), wig20On(to), rate(from), rate(to),
  ]);
  const a = currency === 'USD' ? u1 : c1, b = currency === 'USD' ? u2 : c2;
  return { sp500: change(s1 * u1 / a, s2 * u2 / b), wig20: change(w1 / a, w2 / b) };
}
