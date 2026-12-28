// Weighted average of two lots. Zwraca 0 przy sumie qty <= 0 (guard przed NaN).
export function weightedAvg(qty1, price1, qty2, price2) {
  const total = qty1 + qty2;
  if (total <= 0) return 0;
  return (qty1 * price1 + qty2 * price2) / total;
}

/** Średnia cena tego, co zostaje po sprzedaży. Zwykle bez zmian; XTB rozlicza sprzedaż z konkretnym
 *  zakupem (`position` i jego cena w `costBasis`), więc z kosztu schodzi właśnie tamta partia. */
export function avgAfterSell(qty, avg, tx) {
  const left = qty - tx.qty;
  if (!tx.position || tx.costBasis == null || !(left > 1e-6)) return avg;
  const next = (qty * avg - tx.qty * tx.costBasis) / left;
  return next > 0 ? next : avg;
}
