// Wiersze wykresu zysku niezrealizowanego, malejąco według key ('pl' albo 'pct').
// Przy wielu pozycjach zostaje 5 najlepszych i 5 najgorszych.
export function pnlBarRows(rows, key) {
  const sorted = rows.filter(r => r[key] != null).sort((a, b) => b[key] - a[key]);
  return sorted.length > 10 ? [...sorted.slice(0, 5), ...sorted.slice(-5)] : sorted;
}
