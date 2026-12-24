// Waluty pozycji, gotówki i innych aktywów, dla których nie ma kursu.
export function missingRates({ portfolio = [], cash = {}, otherAssets = [] }, fxRates = {}) {
  const used = [
    ...portfolio.filter(p => p.qty).map(p => p.currency),
    ...Object.entries(cash ?? {}).filter(([, v]) => v).map(([c]) => c),
    ...(otherAssets ?? []).filter(a => a.value).map(a => a.currency),
  ];
  return [...new Set(used.filter(c => c && !(fxRates[c] > 0)))].sort();
}
