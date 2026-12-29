import { rateLimited } from './_rateLimit.js';
import { yahooSymbol } from './_crypto.js';
// Dane finansowe spółek z Yahoo dla serwera (server.py): adresy Rendera Yahoo
// często odrzuca, a z Vercela odpowiada — tak samo jak przy kursach.
//
//   ?symbol=PKO.WA&types=quarterlyNetIncome,annualTotalRevenue  → fundamentals-timeseries
//   ?symbol=PKO.WA&modules=calendarEvents,financialData         → quoteSummary (ciasteczko + crumb)
//
// Zwraca surową odpowiedź Yahoo; liczy i sprawdza ją serwer.

// Własna nazwa, nie udawana przeglądarka: na taką Yahoo odpowiada przy
// sprawozdaniach kodem 429, a na podpisane zapytanie — danymi.
const UA = 'Zyskomierz/1.0 (+https://zyskomierz.com)';
const SYMBOL  = /^[A-Z0-9.\-^=]{1,20}$/i;
const TYPES   = /^((quarterly|annual|trailing)[A-Za-z]{2,60},?){1,90}$/;
const MODULES = new Set(['defaultKeyStatistics', 'calendarEvents', 'financialData', 'summaryDetail', 'price', 'earningsTrend',
  'assetProfile', 'topHoldings', 'quoteType', 'upgradeDowngradeHistory', 'recommendationTrend', 'fundProfile']);
const YEARS = 6;

const get = (url, headers = {}) => fetch(url, { headers: { 'User-Agent': UA, Accept: '*/*', ...headers }, signal: AbortSignal.timeout(9000) });

// Ciasteczko i crumb wspólne dla ciepłej instancji funkcji.
let session = null;
// Po odmowie nie pytamy przez kwadrans: kolejne próby (po trzy zapytania na spółkę) tylko przedłużają limit.
const PAUSE = 15 * 60_000;
let refusedAt = 0;
async function getSession(fresh) {
  if (session && !fresh && Date.now() - session.at < 3600_000) return session;
  if (Date.now() - refusedAt < PAUSE) throw new Error('brak crumb');
  const seed = await get('https://fc.yahoo.com/').catch(() => null);
  const cookie = (seed?.headers.getSetCookie?.() ?? []).map(c => c.split(';')[0]).join('; ');
  for (const host of ['query1', 'query2']) {
    const r = await get(`https://${host}.finance.yahoo.com/v1/test/getcrumb`, { Cookie: cookie });
    const crumb = r.ok ? (await r.text()).trim() : '';
    if (crumb && crumb.length < 40 && !crumb.includes('<')) return (session = { at: Date.now(), cookie, crumb });
  }
  refusedAt = Date.now();
  throw new Error('brak crumb');
}

async function quoteSummary(symbol, modules) {
  for (const fresh of [false, true]) {
    const { cookie, crumb } = await getSession(fresh);
    const r = await get(`https://query1.finance.yahoo.com/v10/finance/quoteSummary/${encodeURIComponent(symbol)}?modules=${modules.join(',')}&crumb=${encodeURIComponent(crumb)}`, { Cookie: cookie });
    if ((r.status === 401 || r.status === 403) && !fresh) continue;
    return r;
  }
}

export default async function handler(req, res) {
  if (rateLimited(req, res)) return;
  const { symbol, types, modules } = req.query;
  const list = String(modules ?? '').split(',').filter(Boolean);
  if (!SYMBOL.test(symbol ?? '') || (types ? !TYPES.test(types) : !list.length || !list.every(m => MODULES.has(m)))) {
    return res.status(400).json({ error: 'bad request' });
  }
  const sym = yahooSymbol(symbol);
  try {
    const now = Math.floor(Date.now() / 1000);
    const r = types
      ? await get(`https://query2.finance.yahoo.com/ws/fundamentals-timeseries/v1/finance/timeseries/${encodeURIComponent(sym)}?type=${types}&merge=false&period1=${now - YEARS * 366 * 86400}&period2=${now}`)
      : await quoteSummary(sym, list);
    if (r.status === 404) return res.status(404).json({ error: 'not found' });
    if (!r.ok) throw new Error(`Yahoo HTTP ${r.status}`);
    const data = await r.json();
    res.setHeader('Cache-Control', 's-maxage=10800, stale-while-revalidate=3600');
    return res.status(200).json(data);
  } catch (e) {
    return res.status(502).json({ error: e.message });
  }
}
