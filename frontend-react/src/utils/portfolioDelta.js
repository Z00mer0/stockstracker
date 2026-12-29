// Zapis samych zmian w portfelu (serwer: portfolio_delta.py). Dane w pamięci są niezmienne:
// czego zapis nie dotknął, to ten sam obiekt co przy ostatniej zgodzie z serwerem.
//   acked — dane, które ma serwer; updated — nowe. null — trzeba wysłać całość.
export function buildDelta(acked, updated) {
  if (!acked?._delta || !Array.isArray(acked.transactions) || !Array.isArray(updated?.transactions)) return null;
  const out = { _changes: true, keep: [] };
  for (const [key, value] of Object.entries(updated)) {
    if (key.startsWith('_') || value === undefined) continue;
    if (value === acked[key]) out.keep.push(key);
    else if (key !== 'transactions') out[key] = value;
  }
  if (updated.transactions === acked.transactions) return out;
  const before = byId(acked.transactions), now = byId(updated.transactions);
  if (!before || !now) return null;
  out.txSet = updated.transactions.filter(t => before.get(t.id) !== t);
  out.txDel = [...before.keys()].filter(id => !now.has(id));
  return out;
}

// null — transakcja bez id albo id powtórzone.
function byId(list) {
  const map = new Map(list.map(t => [t.id, t]));
  return map.size === list.length && !map.has(undefined) && !map.has(null) && !map.has('') ? map : null;
}
