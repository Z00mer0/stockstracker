import { rateLimited } from './_rateLimit.js';
import { gpwQuote, isFundSymbol, isFuture } from './_gpwQuotes.js';
import { cachedQuote } from './_quoteCache.js';
import { yahooSymbol } from './_crypto.js';
import { fetchExtended } from './_extended.js';
// Vercel serverless function — fetches stock quotes server-side (different IP than Render)
// No auth required — stock prices are public data
//
// Kształty odpowiedzi:
//   ?symbols=AAPL              → { quoteResponse: { result: [ ... ] } }  (jak zawsze)
//   ?symbols=AAPL,MSFT&format=map → { quotes: { AAPL: {...}, MSFT: {...} } }
//   ?symbols=AAPL&format=extended → { extended: { AAPL: { session, price, changePct, time } | null } }
// Stary kształt zostaje nietknięty, bo woła go też server.py (`_quote_via_vercel`).

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const MAX_SYMBOLS = 60;
// CDN Vercela: identyczne zapytanie przez minutę bez uruchamiania funkcji.
// Tylko gdy każdy symbol się rozwiązał — błąd przejściowy nie może utknąć w cache.
const CDN_CACHE = 's-maxage=60';

// Zwraca { quote } | { stooq } | { notFound: true } | null (błąd przejściowy).
// `stooq: true` to dziś po prostu „sam kurs, bez zmiany dnia” (nazwa z czasów
// jedynego takiego źródła; czyta ją też server.py) — skąd, mówi `source`.
async function fetchOne(sym) {
  let yahooStatus = null;
  // GPW: drugie źródło równolegle — kontrola kursu z Yahoo albo zapas, gdy Yahoo padnie.
  const secondP = gpwQuote(sym);
  // Fundusze TFI i kontrakty terminowe: Yahoo ich nie zna.
  if (isFundSymbol(sym) || isFuture(sym)) {
    const f = await secondP;
    return f ? { stooq: true, ...f } : { notFound: true, error: 'fund not found' };
  }
  try {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSymbol(sym))}?interval=1d&range=1d`;
    const r = await fetch(url, {
      headers: { 'User-Agent': UA, 'Accept': 'application/json' },
      signal: AbortSignal.timeout(8000),
    });
    yahooStatus = r.status;
    if (!r.ok) throw new Error(`Yahoo HTTP ${r.status}`);
    const data = await r.json();
    const meta = data?.chart?.result?.[0]?.meta;
    if (!meta?.regularMarketPrice) throw new Error('no price in chart');
    const prev = meta.chartPreviousClose;
    const price = meta.regularMarketPrice;
    return {
      quote: {
        regularMarketPrice: price,
        regularMarketChangePercent: prev > 0 ? ((price - prev) / prev) * 100 : null,
        fiftyTwoWeekHigh: meta.fiftyTwoWeekHigh ?? null,
        fiftyTwoWeekLow: meta.fiftyTwoWeekLow ?? null,
        // Kiedy była ostatnia transakcja i w jakiej strefie notuje giełda —
        // bez tego w sobotę „zmiana dziś" to wciąż zmiana z piątku.
        regularMarketTime: meta.regularMarketTime ?? null,
        exchangeTimezoneName: meta.exchangeTimezoneName ?? null,
        // Do podsumowania sesji (obrót = cena × wolumen, nazwa spółki).
        regularMarketVolume: meta.regularMarketVolume ?? null,
        shortName: meta.shortName ?? meta.longName ?? null,
        // Pełna nazwa i rodzaj („ETF”, „EQUITY”) — z nich aplikacja rozpoznaje fundusze (utils/etf.js).
        longName: meta.longName ?? null,
        type: meta.instrumentType ?? null,
        // Waluta notowania (Londyn: GBp = pensy) — klient sprawdza z walutą pozycji.
        currency: meta.currency ?? null,
        // Kurs z drugiego źródła (GPW) — klient porównuje i ostrzega przy rozjeździe.
        priceCheck: await secondP,
      },
    };
  } catch (e1) {
    // Zapas dla GPW — już pobrany równolegle.
    const second = await secondP;
    if (second) return { stooq: true, ...second };
    // Yahoo powiedziało 404 → symbol nie istnieje, nie ma po co ponawiać
    return yahooStatus === 404 ? { notFound: true, error: e1.message } : null;
  }
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (req.method === 'OPTIONS') { res.status(200).end(); return; }
  if (rateLimited(req, res)) return;

  const { symbols, format } = req.query;
  if (!symbols || symbols.length > 1000) {
    return res.status(400).json({ error: 'symbols required' });
  }

  const list = String(symbols).split(',').map(s => s.trim()).filter(Boolean).slice(0, MAX_SYMBOLS);
  if (list.length === 0) return res.status(400).json({ error: 'symbols required' });

  if (format === 'extended') {
    const got = await Promise.all(list.map(sym => cachedQuote(`ext:${sym}`, () => fetchExtended(sym))));
    if (got.every(Boolean)) res.setHeader('Cache-Control', CDN_CACHE);
    return res.status(200).json({ extended: Object.fromEntries(list.map((sym, i) => [sym, got[i]?.extended ?? null])) });
  }

  if (format !== 'map') {
    // Ścieżka zgodności: jeden symbol, odpowiedź dokładnie jak wcześniej.
    const sym = list[0];
    const out = await cachedQuote(sym, fetchOne);
    if (out?.quote || out?.stooq) res.setHeader('Cache-Control', CDN_CACHE);
    if (out?.quote)  return res.status(200).json({ quoteResponse: { result: [out.quote] } });
    if (out?.stooq)  return res.status(200).json({ stooq: true, symbol: sym, price: out.price });
    if (out?.notFound) return res.status(404).json({ error: out.error });
    return res.status(502).json({ error: 'upstream failed' });
  }

  // Wszystkie symbole równolegle — to jest cały sens tego endpointu.
  const settled = await Promise.allSettled(list.map(sym => cachedQuote(sym, fetchOne)));
  const quotes = {};
  list.forEach((sym, i) => {
    const r = settled[i];
    quotes[sym] = r.status === 'fulfilled' ? r.value : null;
  });
  if (Object.values(quotes).every(q => q != null)) res.setHeader('Cache-Control', CDN_CACHE);
  return res.status(200).json({ quotes });
}
