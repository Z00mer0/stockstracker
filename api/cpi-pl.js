import { rateLimited } from './_rateLimit.js';
// Inflacja w Polsce: [{ date: 'RRRR-MM-01', price: poziom }] rosnąco, tylko
// ogłoszone miesiące. Poziom ułożony tak, że price(m) / price(m − 12) daje
// dokładnie wskaźnik r/r — z niego liczy się oprocentowanie obligacji COI, EDO,
// ROS i ROD.
//
// Źródło: GUS (CPI — ten wskaźnik jest w listach emisyjnych), a gdy nie odpowie,
// Eurostat (HICP, koszyk trochę inny, różnica do ok. 0,5 pkt proc.).

const UA = 'Zyskomierz/1.0 (+https://myfund-app.vercel.app)';
const GUS_PAGE = 'https://stat.gov.pl/obszary-tematyczne/ceny-handel/wskazniki-cen/wskazniki-cen-towarow-i-uslug-konsumpcyjnych-pot-inflacja-/miesieczne-wskazniki-cen-towarow-i-uslug-konsumpcyjnych-od-1982-roku/';
const EUROSTAT_URL = 'https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/prc_hicp_minr?geo=PL&unit=I25&coicop18=TOTAL&format=JSON';
const FROM_YEAR = 1996;

// CSV GUS: „…;Polska;Analogiczny miesiąc poprzedniego roku = 100;2026;7;103,0;;;”
export function parseGusCpi(csv) {
  const yoy = new Map(), mom = new Map();
  for (const line of csv.split(/\r?\n/)) {
    const [, , kind = '', year, month, value] = line.split(';');
    const v = parseFloat(String(value ?? '').replace(',', '.'));
    if (!/^\d{4}$/.test(year ?? '') || !(v > 0)) continue;
    const key = `${year}-${String(month).padStart(2, '0')}`;
    if (kind.startsWith('Analogiczny')) yoy.set(key, v / 100);
    else if (kind.startsWith('Poprzedni miesi')) mom.set(key, v / 100);
  }
  const level = new Map();
  let base = 100;
  for (let y = FROM_YEAR - 1; ; y++) {
    for (let m = 1; m <= 12; m++) {
      const mm = String(m).padStart(2, '0'), key = `${y}-${mm}`;
      if (y < FROM_YEAR) { base *= mom.get(key) ?? 1; level.set(key, base); continue; }
      const before = level.get(`${y - 1}-${mm}`);
      if (!yoy.has(key) || before == null) return [...level].filter(([k]) => k >= `${FROM_YEAR}`).map(([k, price]) => ({ date: `${k}-01`, price: Math.round(price * 1e6) / 1e6 }));
      level.set(key, before * yoy.get(key));
    }
  }
}

export function parseEurostat(body) {
  const index = body?.dimension?.time?.category?.index ?? {}, values = body?.value ?? {};
  return Object.entries(index)
    .filter(([, pos]) => values[String(pos)] != null)
    .map(([period, pos]) => ({ date: `${period}-01`, price: values[String(pos)] }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

const get = async (url, accept) => {
  const r = await fetch(url, { headers: { Accept: accept, 'User-Agent': UA }, signal: AbortSignal.timeout(12000) });
  if (!r.ok) throw new Error(`${new URL(url).host} HTTP ${r.status}`);
  return r;
};

async function fromGus() {
  // Nazwa pliku zmienia się przy każdej aktualizacji — adres bierzemy ze strony.
  const page = await (await get(GUS_PAGE, 'text/html')).text();
  const href = page.match(/href="([^"]+wskazniki_cen[^"]+\.csv)"/i)?.[1];
  if (!href) throw new Error('GUS: brak pliku na stronie');
  const csv = new TextDecoder('windows-1250').decode(await (await get(new URL(href, GUS_PAGE).href, 'text/csv')).arrayBuffer());
  return parseGusCpi(csv);
}

// Najnowszy miesiąc sprzed najwyżej 4 — inaczej źródło stanęło (jak zbiór
// Eurostatu w grudniu 2025) i nie wolno udawać, że to bieżąca inflacja.
export const isFresh = (pts, now = new Date()) => pts.length > 24
  && Date.parse(pts.at(-1).date) > Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 4, 1);

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (req.method === 'OPTIONS') { res.status(200).end(); return; }
  if (rateLimited(req, res)) return;
  const sources = [['GUS', fromGus], ['Eurostat', async () => parseEurostat(await (await get(EUROSTAT_URL, 'application/json')).json())]];
  let stale = null;
  for (const [name, load] of sources) {
    try {
      const pts = await load();
      if (isFresh(pts)) {
        res.setHeader('X-Data-Source', name);
        res.setHeader('Cache-Control', 's-maxage=43200, stale-while-revalidate=43200');
        return res.status(200).json(pts);
      }
      if (pts.length) stale ??= pts;
    } catch (e) {
      console.error(`cpi-pl ${name}:`, e.message);
    }
  }
  if (stale) {
    res.setHeader('Cache-Control', 's-maxage=3600');
    return res.status(200).json(stale);
  }
  return res.status(502).json({ error: 'cpi_unavailable' });
}
