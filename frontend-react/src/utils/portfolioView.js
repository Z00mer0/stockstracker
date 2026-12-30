// Widok zbiorczy: „Wszystkie” albo grupa portfeli („group:<id>”) — tylko do
// odczytu, dane łączone z kilku portfeli (/api/portfolios/all/data[?ids=]).
export const isAggregateView = id => id === 'all' || String(id ?? '').startsWith('group:');
export const groupIdOf = id => (String(id ?? '').startsWith('group:') ? String(id).slice(6) : null);

export function dataUrlFor(id, groups = []) {
  if (id === 'all') return '/api/portfolios/all/data';
  const gid = groupIdOf(id);
  if (gid) {
    const g = groups.find(x => x.id === gid);
    return `/api/portfolios/all/data?ids=${(g?.portfolioIds ?? []).join(',')}`;
  }
  return `/api/portfolios/${id}/data`;
}

// Waluta kwot dla portfela albo widoku zbiorczego: wspólna waluta wszystkich portfeli w nim, a przy różnych — złoty.
export function currencyOf(id, portfolios = [], groups = []) {
  const own = portfolios.find(p => p.id === id);
  if (own) return own.currency || 'PLN';
  const ids = groupIdOf(id) ? groups.find(g => g.id === groupIdOf(id))?.portfolioIds ?? [] : null;
  const all = new Set(portfolios.filter(p => !ids || ids.includes(p.id)).map(p => p.currency || 'PLN'));
  return all.size === 1 ? [...all][0] : 'PLN';
}

// Okno spółki pamięta pozycję z chwili kliknięcia: otwarte przed kursami albo
// zostawione otwarte pokazywało stary (lub żaden) zysk. Zwraca tę samą pozycję z bieżącej listy.
export const livePosition = (item, positions) =>
  positions.find(p => p.symbol === item.symbol && p._portfolioId === item._portfolioId) ?? item;

export const currencyLabel = currency => (currency === 'PLN' ? 'zł' : currency);
