// Skala i opisy wykresu wartości portfela z linią wpłat minus wypłaty (kapitał własny).
// Kto wyjął więcej, niż wpłacił, ma ją poniżej zera.

// Tyle wysokości wykresu ma zostać dla samej wartości, gdy linia wpłat rozciąga oś.
const MIN_SHARE = 0.4;

// totals, paid: kwoty dzień po dniu w walucie wyświetlania (paid: null — brak danych).
// showPaid: czy linia wpłat mieści się na osi; bez niej wartość byłaby płaską kreską.
export function valueScale(totals, paid = []) {
  const known = paid.filter(v => v != null);
  const lo = Math.min(...totals), hi = Math.max(...totals);
  const all = [...totals, ...known], min = Math.min(...all), max = Math.max(...all);
  const showPaid = known.length > 0 && (Math.min(...known) >= lo * 0.3 || (hi - lo) / (max - min) >= MIN_SHARE);
  const [from, to] = showPaid ? [min, max] : [lo, hi];
  return { min: from < 0 ? from - (to - from) * 0.02 : from * 0.992, max: to * 1.008, showPaid };
}

// Wpłaty minus wypłaty słowami: ujemne „Wpłacono” wyglądało jak błąd.
export function paidText(v) {
  return v <= -0.5 ? { label: 'paid_out_more', amount: -v } : { label: 'paid_net', amount: Math.max(0, v) };
}
