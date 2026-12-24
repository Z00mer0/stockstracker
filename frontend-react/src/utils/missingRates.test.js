import { describe, it, expect } from 'vitest';
import { missingRates, excludeMissing } from './missingRates.js';

describe('missingRates', () => {
  const fx = { PLN: 1, USD: 3.6 };
  it('wymienia waluty bez kursu, każdą raz', () => {
    expect(missingRates({
      portfolio: [{ qty: 1, currency: 'CAD' }, { qty: 2, currency: 'USD' }, { qty: 0, currency: 'JPY' }],
      cash: { CAD: 5, CHF: 0, PLN: 10 }, otherAssets: [{ value: 3, currency: 'AUD' }, { value: 1 }],
    }, fx)).toEqual(['AUD', 'CAD']);
  });
  it('nic, gdy wszystkie kursy są', () => expect(missingRates({ portfolio: [{ qty: 1, currency: 'USD' }] }, fx)).toEqual([]));
  it('kurs 0 dla waluty bez kursu, reszta bez zmian', () => {
    expect(excludeMissing(fx, { portfolio: [{ qty: 1, currency: 'TWD' }] })).toEqual({ PLN: 1, USD: 3.6, TWD: 0 });
    expect(excludeMissing(fx, { portfolio: [{ qty: 1, currency: 'USD' }] })).toBe(fx);
  });
});
