import { expect, it } from 'vitest';
import { assetClasses } from './assetClasses.js';

it('dzieli cały majątek na klasy, w złotych, od największej', () => {
  const { rows, total } = assetClasses({
    positions: [{ symbol: 'PKO.WA', valuePLN: 3000 }, { symbol: 'AAPL', valuePLN: null, costPLN: 1000 }, { symbol: 'BTC-USD', valuePLN: 500 }, { symbol: '1048.N', assetType: 'fund', valuePLN: 500 }],
    bonds: [{ type: 'EDO', valuePLN: 1500 }, { type: 'CORP', valuePLN: 500 }],
    cash: { USD: 100, PLN: 100 },
    otherAssets: [{ category: 'ppk', value: 1000, currency: 'PLN' }, { category: 'ppe', value: 500, currency: 'PLN' }, { category: 'dawna', value: 1000, currency: 'PLN' }],
    fxRates: { PLN: 1, USD: 4 },
  });
  expect(total).toBe(10000);
  expect(Object.fromEntries(rows.map(r => [r.key, r.pct]))).toEqual({
    ac_stocks: 40, ac_crypto: 5, ac_funds: 5, ac_treasury: 15, ac_corp_bonds: 5, type_cash: 5, ac_pension: 15, asset_cat_other: 10,
  });
  expect(rows[0].key).toBe('ac_stocks');
});

it('pusty portfel', () => expect(assetClasses({})).toEqual({ rows: [], total: 0 }));
