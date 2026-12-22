// Kryptowaluty w aplikacji mają krótkie symbole (BTC, ETH). Na giełdzie to
// zupełnie inne instrumenty — „BTC” to fundusz Grayscale po ok. 40 $, „LINK”
// i „UNI” to spółki — więc pytając Yahoo, trzeba podać parę z dolarem.
// Ta sama lista: frontend-react/src/utils/crypto.js i server.py (pilnuje test).
const SPECIAL = { UNI: 'UNI7083', APT: 'APT21794', ARB: 'ARB11841', SUI: 'SUI20947', TON: 'TON11419', PEPE: 'PEPE24478',
  POL: 'POL28321', MATIC: 'POL28321' };      // MATIC zamieniony 1:1 na POL, stare notowanie stoi;
export const CRYPTO = ['BTC', 'ETH', 'SOL', 'BNB', 'XRP', 'ADA', 'DOGE', 'MATIC', 'POL', 'DOT', 'SHIB',
  'AVAX', 'LINK', 'UNI', 'LTC', 'BCH', 'ATOM', 'XLM', 'NEAR', 'APT', 'ARB',
  'OP', 'INJ', 'SUI', 'TRX', 'TON', 'PEPE', 'WIF'];
const MAP = Object.fromEntries(CRYPTO.map(s => [s, `${SPECIAL[s] ?? s}-USD`]));

export const yahooSymbol = sym => MAP[String(sym ?? '').toUpperCase()] ?? sym;
