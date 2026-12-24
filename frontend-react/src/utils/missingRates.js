// Waluty pozycji, gotówki i innych aktywów, dla których nie ma kursu.
export function missingRates({ portfolio = [], cash = {}, otherAssets = [] }, fxRates = {}) {
  const used = [
    ...portfolio.filter(p => p.qty).map(p => p.currency),
    ...Object.entries(cash ?? {}).filter(([, v]) => v).map(([c]) => c),
    ...(otherAssets ?? []).filter(a => a.value).map(a => a.currency),
  ];
  return [...new Set(used.filter(c => c && !(fxRates[c] > 0)))].sort();
}

// Te waluty dostają kurs 0: kwoty nie wchodzą do sum. Bez wpisu cała aplikacja liczyła je 1:1 do złotego.
export function excludeMissing(fxRates, holdings) {
  const missing = missingRates(holdings, fxRates);
  return missing.length ? { ...fxRates, ...Object.fromEntries(missing.map(c => [c, 0])) } : fxRates;
}
