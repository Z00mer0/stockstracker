import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { CRYPTO_SYMBOLS, yahooSymbol, cryptoQuoteCurrency } from './crypto.js';
import { CRYPTO, yahooSymbol as apiSymbol } from '../../../api/_crypto.js';

describe('krypto', () => {
  it('Yahoo dostaje parę z dolarem, akcje bez zmian', () => {
    expect(yahooSymbol('BTC')).toBe('BTC-USD');
    expect(yahooSymbol('UNI')).toBe('UNI7083-USD');
    expect(yahooSymbol('BTC-EUR')).toBe('BTC-EUR');
    expect(yahooSymbol('PKO.WA')).toBe('PKO.WA');
  });

  it('waluta kursu: dolar, z pary jej waluta, akcje — null', () => {
    expect(cryptoQuoteCurrency('BTC')).toBe('USD');
    expect(cryptoQuoteCurrency('ETH-EUR')).toBe('EUR');
    expect(cryptoQuoteCurrency('AAPL')).toBeNull();
    expect(cryptoQuoteCurrency('XYZ', new Set(['XYZ']))).toBe('USD');
  });

  it('ta sama lista w aplikacji, na Vercelu i na serwerze', () => {
    expect([...CRYPTO_SYMBOLS].sort()).toEqual([...CRYPTO].sort());
    const py = readFileSync('../server.py', 'utf8').split('_CRYPTO_YAHOO = ')[1].split('def _yahoo_symbol')[0];
    for (const s of CRYPTO) {
      expect(apiSymbol(s)).toBe(yahooSymbol(s));
      const base = yahooSymbol(s).replace('-USD', '');
      expect(py).toContain(base === s ? `'${s}'` : `${s}='${base}-USD'`);
    }
    expect(py.match(/'[A-Z]+'/g)).toHaveLength(CRYPTO.length);
  });
});
