// Dane funduszy ETF (opłata, sektory, kraje, skład) zebrane od wystawców przez tools/etf_facts.py.
// Plik wczytuje się dopiero, gdy jest potrzebny. Fundusz spoza niego: to, co odda /api/etf-holdings (Yahoo).
//   { isin, ter (% rocznie), acc (dywidendy: true — reinwestowane, false — wypłacane), idx, rep: 'physical' | 'synthetic', lev,
//     aum: [kwota, waluta], start, count, assets: { stock, bond, cash… }, sectors, countries (kody ISO), maturity, top: [{ n, s?, w }], asOf, src }
//   Udziały w procentach.
import { etfKey } from './etf.js';

let pending = null;
export const loadEtfFacts = () => (pending ??= import('../data/etfFacts.json').then(m => m.default).catch(e => { pending = null; throw e; }));

export const factsOf = (facts, symbol) => facts?.[etfKey(symbol)] ?? null;

const share = o => Object.fromEntries(Object.entries(o ?? {}).map(([k, v]) => [k === 'Other' ? 'Inne' : k, v / 100]));

// Skład w kształcie /api/etf-holdings (wagi 0–1) — dla alokacji sektorowej i „Co naprawdę masz”.
// Fundusz akcyjny bez składu w pliku (wystawca nie pozwala go powielać) — skład daje serwer. Złoto i obligacje zostają swoją grupą.
export const lacksHoldings = f => !f.top && !f.sectors && f.assets?.stock > 50;

export const toHoldings = f => (f?.sectors || f?.top
  ? { name: '', holdings: (f.top ?? []).map(h => ({ symbol: h.s ?? null, name: h.n, weight: h.w / 100 })), sectors: share(f.sectors) } : null);

const percent = o => Object.fromEntries(Object.entries(o ?? {}).map(([k, v]) => [k === 'Inne' ? 'Other' : k, Math.round(v * 1000) / 10]).sort((a, b) => b[1] - a[1]));

// Odpowiedź /api/etf-holdings → ten sam kształt co plik.
export const fromHoldings = d => (d ? {
  ...(d.ter != null ? { ter: Math.round(d.ter * 1e4) / 100 } : {}),
  ...(Object.keys(d.assets ?? {}).length ? { assets: percent(d.assets) } : {}),
  ...(Object.keys(d.sectors ?? {}).length ? { sectors: percent(d.sectors) } : {}),
  ...(d.holdings?.length ? { top: d.holdings.map(h => ({ n: h.name, ...(h.symbol ? { s: h.symbol } : {}), w: h.weight * 100 })) } : {}),
  src: 'Yahoo Finance',
} : null);

// Karta z /api/etf-info (etf_data.json: rejestry i giełda, dla części funduszy skład: z karty wystawcy albo — gdy jest `of` — z raportu SEC funduszu z USA) → ten sam kształt.
export const fromCard = c => (c ? {
  isin: c.isin,
  ...(c.country ? { country: c.country } : {}),
  ...(c.ter != null ? { ter: c.ter } : {}),
  ...(c.policy ? { acc: c.policy === 'A' } : {}),
  ...(c.replication ? { rep: c.replication === 'swap' ? 'synthetic' : 'physical' } : {}),
  ...(c.aum ? { aum: [c.aum * 1e6, c.aumCurrency] } : {}),
  ...c.composition,                                    // sektory, kraje, terminy, największe pozycje i ich data
  asOf: c.composition?.asOf ?? c.asOf,
  src: c.country === 'PL' ? 'Beta ETF, ESMA' : `Deutsche Börse, ESMA${c.terDate || (c.composition && !c.composition.of) ? `, ${c.family}` : ''}${c.composition?.of ? ', SEC' : ''}`,
} : null);

/** Kraj po kodzie ISO w języku aplikacji. */
export function countryName(code, locale) {
  try { return new Intl.DisplayNames([locale], { type: 'region' }).of(code); } catch { return code; }
}
