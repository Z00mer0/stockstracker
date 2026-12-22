// Rozpoznawanie kryptowalut — wspólne dla notowań i PIT-38.
export const CRYPTO_SYMBOLS = new Set([
  'BTC','ETH','SOL','BNB','XRP','ADA','DOGE','MATIC','POL','DOT','SHIB',
  'AVAX','LINK','UNI','LTC','BCH','ATOM','XLM','NEAR','APT','ARB',
  'OP','INJ','SUI','TRX','TON','PEPE','WIF',
]);

// Symbol dla Yahoo: BTC → BTC-USD (samo „BTC” to na giełdzie fundusz Grayscale,
// „LINK” i „UNI” to spółki). Ta sama lista w api/_crypto.js i server.py.
const YAHOO_SPECIAL = { UNI: 'UNI7083', APT: 'APT21794', ARB: 'ARB11841', SUI: 'SUI20947', TON: 'TON11419', PEPE: 'PEPE24478',
  POL: 'POL28321', MATIC: 'POL28321' };      // MATIC zamieniony 1:1 na POL;
export function yahooSymbol(symbol) {
  const s = String(symbol ?? '').toUpperCase();
  return CRYPTO_SYMBOLS.has(s) ? `${YAHOO_SPECIAL[s] ?? s}-USD` : symbol;
}

// Waluta, w której przychodzi kurs krypto: z pary (ETH-EUR → EUR), inaczej
// dolar. null — to nie krypto.
export function cryptoQuoteCurrency(symbol, extra) {
  if (!isCryptoSymbol(symbol, extra)) return null;
  const pair = String(symbol).toUpperCase().match(/-(EUR|PLN)$/);
  return pair ? pair[1] : 'USD';
}

// Symbol z listy, para w stylu Yahoo (BTC-USD) albo symbol oznaczony jako
// krypto w pozycjach (`extra`, np. własny token dodany w oknie krypto).
export function isCryptoSymbol(symbol, extra) {
  const s = String(symbol ?? '').toUpperCase();
  return CRYPTO_SYMBOLS.has(s) || /-(USD|USDT|USDC|EUR|PLN)$/.test(s) || !!extra?.has(s);
}
