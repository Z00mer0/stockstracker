// Indeksy spoza giełdy w Historii: [{ date, price }] rosnąco.

const isoDay = ms => new Date(ms).toISOString().slice(0, 10);

/** Dane miesięczne (RRRR-MM-01) z datą końca miesiąca. Najnowsza inflacja jest zawsze sprzed miesiąca: z datą
 *  pierwszego dnia rok obejmował tylko 11 miesięcy, a ostatni miesiąc dawał 0%. */
export const monthEndSeries = rows => rows.map(p => {
  const [y, m] = p.date.split('-');
  return { ...p, date: isoDay(Date.UTC(y, m, 0)) };
});

/** Lokata 5% rocznie, kapitalizowana codziennie. Dni liczone w UTC — bez powtórki po zmianie czasu. */
export function depositSeries(from, to) {
  const start = Date.parse(from), days = Math.round((Date.parse(to) - start) / 864e5);
  return Array.from({ length: days + 1 }, (_, i) => ({ date: isoDay(start + i * 864e5), price: 1000 * 1.05 ** (i / 365) }));
}
