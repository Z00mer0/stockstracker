// Historia wartości aktywów wycenianych ręcznie (PPK, nieruchomości, złoto…):
// asset.history = [{ date, value, paid? }] rosnąco, w walucie aktywa. Ostatni
// wpis to obecna wartość. paid — suma wpłat na PPK/PPE z tego dnia.
export const pensionPaid = p => (p ? (Number(p.own) || 0) + (Number(p.employer) || 0) + (Number(p.state) || 0) : undefined);

const entry = (date, value, pension) => ({ date, value, ...(pension ? { paid: pensionPaid(pension) } : {}) });

/** Historia aktywa; stare wpisy bez niej zaczynają od dnia ostatniej aktualizacji. */
export const historyOf = asset => asset.history ?? (asset.value != null && asset.updatedAt ? [entry(asset.updatedAt, asset.value, asset.pension)] : []);

/**
 * Zapis wartości na dzień `date`. Nowsza niż ostatnia staje się obecną; dawna
 * uzupełnia tylko historię. Zwraca { value, pension, history }.
 */
export function recordValue(asset, { value, pension, date }) {
  const before = historyOf(asset);
  const last = before.at(-1);
  const next = entry(date, value, pension);
  // Sama zmiana nazwy albo notatki nie dopisuje punktu.
  const same = last && last.value === next.value && last.paid === next.paid && date >= last.date;
  const history = same ? before : [...before.filter(h => h.date !== date), next].sort((a, b) => a.date.localeCompare(b.date));
  const current = !last || date >= last.date;
  return { value: current ? value : asset.value, pension: current ? pension : asset.pension, history };
}

// Zmiana wartości mieszkania, złota czy auta to zysk albo strata. Przy koncie
// i „innych” nie wiemy, czy to nie dopłata — traktujemy ją jak wpłatę.
const REVALUED = new Set(['real_estate', 'metals', 'vehicle']);

/**
 * Wartość i kapitał w dniu `date`; między wpisami po linii prostej.
 * fixed — nie znamy historii z tego dnia (jeden wpis albo dzień sprzed pierwszego).
 */
export function assetAt(asset, date) {
  const now = Number(asset.value) || 0;
  const h = asset.history ?? [];
  if (h.length < 2 || date < h[0].date) { const v = h.length < 2 ? now : h[0].value; return { value: v, capital: v, fixed: true }; }
  const points = [...h.slice(0, -1), { ...h.at(-1), value: now }];
  const i = points.findLastIndex(p => p.date <= date);
  const a = points[i], b = points[i + 1];
  const part = b ? (Date.parse(date) - Date.parse(a.date)) / (Date.parse(b.date) - Date.parse(a.date)) : 0;
  const between = key => a[key] + ((b?.[key] ?? a[key]) - a[key]) * part;
  const value = between('value');
  const known = points.every(p => p.paid > 0);
  const capital = known ? points[0].value + between('paid') - points[0].paid : REVALUED.has(asset.category) ? points[0].value : value;
  return { value, capital, fixed: false };
}
