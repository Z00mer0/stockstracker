// Cały majątek w podziale na klasy aktywów: akcje, ETF-y, fundusze, krypto,
// obligacje, gotówka i „inne aktywa” (lokaty, PPK, nieruchomości…).
//   bonds: [{ type, valuePLN }] — już wycenione.
// → { rows: [{ key, valuePLN, pct }] malejąco, total } — key to klucz tłumaczenia.
import { isCryptoSymbol } from './crypto.js';

const OTHER_KEY = {
  savings: 'ac_savings', ppk: 'ac_pension', ppe: 'ac_pension', real_estate: 'asset_cat_real_estate',
  metals: 'asset_cat_metals', vehicle: 'asset_cat_vehicle', futures: 'asset_cat_futures',
};

export function assetClasses({ positions = [], bonds = [], cash = {}, otherAssets = [], fxRates = {} }) {
  const sums = new Map();
  const add = (key, v) => { if (v > 0) sums.set(key, (sums.get(key) ?? 0) + v); };
  for (const p of positions) {
    add(p.assetType === 'fund' ? 'ac_funds' : p.assetType === 'crypto' || isCryptoSymbol(p.symbol) ? 'ac_crypto' : p.etf ? 'ac_etfs' : 'ac_stocks',
      p.valuePLN ?? p.costPLN);
  }
  for (const b of bonds) add(b.type === 'CORP' ? 'ac_corp_bonds' : 'ac_treasury', b.valuePLN);
  for (const [cur, v] of Object.entries(cash)) add('type_cash', v * (fxRates[cur] ?? 1));
  for (const a of otherAssets) add(OTHER_KEY[a.category] ?? 'asset_cat_other', (a.value || 0) * (fxRates[a.currency] ?? 1));
  const total = [...sums.values()].reduce((s, v) => s + v, 0);
  return { total, rows: [...sums].map(([key, valuePLN]) => ({ key, valuePLN, pct: valuePLN / total * 100 })).sort((a, b) => b.valuePLN - a.valuePLN) };
}
