import { describe, expect, it } from 'vitest';
import facts from '../data/etfFacts.json';
import { etfInfo, etfKey } from './etf.js';
import { countryName, factsOf, fromCard, fromHoldings, lacksHoldings, toHoldings } from './etfFacts.js';
import { sectorLabel } from './sectors.js';

const sum = o => Object.values(o).reduce((a, b) => a + b, 0);

describe('dane funduszy (etfFacts.json)', () => {
  it('każdy wpis należy do funduszu z listy i ma sensowne liczby', () => {
    expect(Object.keys(facts).length).toBeGreaterThan(100);
    for (const [k, f] of Object.entries(facts)) {
      expect(etfKey(k), k).toBe(k);
      if (f.ter != null) { expect(f.ter, k).toBeGreaterThan(0); expect(f.ter, k).toBeLessThan(3); }
      for (const part of ['sectors', 'countries', 'assets']) if (f[part]) { expect(sum(f[part]), `${k} ${part}`).toBeGreaterThan(97); expect(sum(f[part]), `${k} ${part}`).toBeLessThan(101.5); }
      for (const h of f.top ?? []) expect(h.w, k).toBeGreaterThan(0);
      for (const s of Object.keys(f.sectors ?? {})) if (s !== 'Other') expect(sectorLabel(s, () => 'znany'), `${k} ${s}`).toBe('znany');
      for (const c of Object.keys(f.countries ?? {})) if (c !== 'Other') expect(countryName(c, 'pl-PL'), `${k} ${c}`).not.toBe(c);
    }
  });

  it('to samo dla każdego notowania funduszu; spółka i nieznany fundusz — null', () => {
    expect(factsOf(facts, 'CSP1.L')).toBe(factsOf(facts, 'SXR8.DE'));
    expect(factsOf(facts, 'cspx.l').ter).toBe(0.07);
    expect([factsOf(facts, 'AAPL'), factsOf(facts, 'ZZZZ.DE'), factsOf(null, 'SXR8.DE')]).toEqual([null, null, null]);
    expect(etfInfo('AAPL', 'Apple Inc.', 'EQUITY')).toBeNull();
  });

  it('skład w ułamkach dla alokacji; złoto i obligacje zostają swoją grupą', () => {
    const h = toHoldings({ sectors: { Technology: 60, Other: 40 }, top: [{ n: 'Apple Inc', s: 'AAPL', w: 7.5 }, { n: 'Nestle SA', w: 2 }] });
    expect(h.sectors).toEqual({ Technology: 0.6, Inne: 0.4 });
    expect(h.holdings).toEqual([{ symbol: 'AAPL', name: 'Apple Inc', weight: 0.075 }, { symbol: null, name: 'Nestle SA', weight: 0.02 }]);
    // iShares: skład tylko do użytku osobistego, więc nie ma go w pliku; o akcje pytamy serwer, o obligacje i złoto nie.
    for (const [k, f] of Object.entries(facts)) if (f.src === 'iShares') expect([f.top, f.maturity], k).toEqual([undefined, undefined]);
    expect(['IUSN.DE', 'QDVE.DE', 'SXR8.DE', 'EUNA.DE', 'PPFB.DE'].map(k => lacksHoldings(facts[k]))).toEqual([true, false, false, false, false]);
    expect([toHoldings(facts['PPFB.DE']), toHoldings(facts['EUNA.DE']), toHoldings(null)]).toEqual([null, null, null]);
  });

  it('odpowiedź serwera w tym samym kształcie', () => {
    expect(fromHoldings({ ter: 0.000945, assets: { stock: 0.995, cash: 0.005 }, sectors: { Energy: 0.1, Technology: 0.3, Inne: 0.01 }, holdings: [{ symbol: null, name: 'X', weight: 0.071 }] }))
      .toEqual({ ter: 0.09, assets: { stock: 99.5, cash: 0.5 }, sectors: { Technology: 30, Energy: 10, Other: 1 }, top: [{ n: 'X', w: 7.1 }], src: 'Yahoo Finance' });
    expect(fromHoldings(undefined)).toBeNull();
  });

  it('karta z rejestru w tym samym kształcie; czego nie ma, tego nie zgaduje', () => {
    expect(fromCard({ isin: 'LU1', country: 'LU', policy: 'D', replication: 'swap', aum: 1200, aumCurrency: 'EUR', asOf: '2026-10-31' }))
      .toEqual({ isin: 'LU1', country: 'LU', acc: false, rep: 'synthetic', aum: [1.2e9, 'EUR'], asOf: '2026-10-31', src: 'Deutsche Börse, ESMA' });
    expect(fromCard({ isin: 'IE1', country: 'IE', ter: 0.07, terDate: '2026-12-15', family: 'iShares' })).toMatchObject({ ter: 0.07, src: 'Deutsche Börse, ESMA, iShares' });
    expect(fromCard({ isin: 'IE1', country: 'IE', asOf: '2026-12-20', family: 'SPDR', composition: { sectors: { Energy: 100 }, asOf: '2026-11-30' } })).toMatchObject({ sectors: { Energy: 100 }, asOf: '2026-11-30', src: 'Deutsche Börse, ESMA, SPDR' });
    expect(fromCard({ isin: 'IE1', country: 'IE', composition: { sectors: { Energy: 100 }, of: 'IVV', asOf: '2026-09-30' } })).toMatchObject({ of: 'IVV', src: 'Deutsche Börse, ESMA, SEC' });
    expect(fromCard({ isin: 'IE1', country: 'IE' })).not.toHaveProperty('acc');
    expect(fromCard(null)).toBeNull();
  });
});
