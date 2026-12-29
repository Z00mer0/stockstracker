import { rateLimited } from './_rateLimit.js';
// Kursy walut: dzienny kurs Europejskiego Banku Centralnego (frankfurter.app), a dla głównych walut
// bieżący kurs rynkowy z Yahoo. Bez Yahoo zostaje sam kurs dzienny.
// Pamięć na serwerach Vercela: 5 minut.

const LIVE = ['USD', 'EUR', 'GBP', 'CHF', 'CAD', 'SEK', 'NOK', 'DKK', 'CZK'];
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

// { USD: złotych za dolara, … }
async function liveRates() {
  try {
    const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/spark?symbols=${LIVE.map(c => `${c}PLN=X`).join(',')}&range=1d&interval=1d`, {
      headers: { 'User-Agent': UA, Accept: 'application/json' },
      signal: AbortSignal.timeout(5000),
    });
    if (!r.ok) return {};
    const data = await r.json();
    return Object.fromEntries(LIVE.map(c => [c, data[`${c}PLN=X`]?.close?.findLast(v => v > 0)]));
  } catch {
    return {};
  }
}

/** rates: ile waluty za 1 USD (tak podaje bank). Kurs rynkowy odległy o ponad 5% to błąd źródła — zostaje dzienny. */
export function withLive(rates, live) {
  const pln = c => {
    const daily = rates.PLN / (rates[c] ?? 1);
    return live[c] > 0 && Math.abs(live[c] / daily - 1) < 0.05 ? live[c] : daily;
  };
  const usd = pln('USD');
  return Object.fromEntries(Object.keys(rates).map(c => [c, c === 'PLN' ? usd : usd / pln(c)]));
}

export default async function handler(req, res) {
  if (rateLimited(req, res)) return;
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=300');

  try {
    const [r, live] = await Promise.all([
      fetch('https://api.frankfurter.app/latest?from=USD&to=PLN,EUR,GBP,CHF,DKK,SEK,NOK,CZK,CAD,AUD,JPY,HUF,HKD,SGD,TRY,ILS,RON,ZAR,MXN,BRL,INR,KRW,CNY,NZD,ISK', {
        headers: { 'Accept': 'application/json' },
        signal: AbortSignal.timeout(8000),
      }),
      liveRates(),
    ]);
    if (!r.ok) throw new Error(`Frankfurter HTTP ${r.status}`);
    const data = await r.json();
    return res.status(200).json({ ...data, rates: withLive(data.rates, live) });
  } catch (e) {
    return res.status(502).json({ error: e.message });
  }
}
