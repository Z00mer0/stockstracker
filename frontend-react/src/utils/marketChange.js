// Zmiana rynku w okresie, do porównania z portfelem: indeksy z dywidendami, w złotych
// (portfel też liczy dywidendy i jest w złotych). { sp500, wig20 } w %, null gdy brak notowań.
import { fetchPriceOnDate } from './priceOnDate.js';
import { wig20On } from './wig20.js';

const change = (a, b) => (a > 0 && b > 0 ? (b / a - 1) * 100 : null);

export async function marketChange(from, to) {
  const price = (symbol, date) => fetchPriceOnDate(symbol, date).then(p => p?.price ?? null).catch(() => null);
  const [s1, s2, u1, u2, w1, w2] = await Promise.all([
    price('^SP500TR', from), price('^SP500TR', to), price('USDPLN=X', from), price('USDPLN=X', to), wig20On(from), wig20On(to),
  ]);
  return { sp500: change(s1 * u1, s2 * u2), wig20: change(w1, w2) };
}
