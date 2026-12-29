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

// CSV GUS: „…;Polska;Analogiczny miesiąc poprzedniego roku = 100;2026;7;103,0;;;”. Jest tam też wskaźnik
// narastający (średnia od początku roku) — również „Analogiczny…”, więc liczy się cały początek nazwy.
export function parseGusCpi(csv) {
  const yoy = new Map(), mom = new Map();
  for (const line of csv.split(/\r?\n/)) {
    const [, , kind = '', year, month, value] = line.split(';');
    const v = parseFloat(String(value ?? '').replace(',', '.'));
    if (!/^\d{4}$/.test(year ?? '') || !(v > 0)) continue;
    const key = ym(year, month);
    if (kind.startsWith('Analogiczny miesi')) yoy.set(key, v / 100);
    else if (kind.startsWith('Poprzedni miesi')) mom.set(key, v / 100);
  }
  const months = [];
  for (let y = FROM_YEAR, m = 1; yoy.has(ym(y, m)); m === 12 ? (y++, m = 1) : m++) months.push([y, m]);
  // Ostatni rok z m/m, wcześniejsze miesiące wstecz z r/r: obie ogłoszone liczby się zgadzają.
  const level = new Map();
  let next = 100;
  for (const [i, [y, m]] of [...months].reverse().entries()) {
    const later = ym(y + 1, m);
    level.set(ym(y, m), i < 12 ? next : level.get(later) / yoy.get(later));
    next /= mom.get(ym(y, m)) ?? 1;
  }
  return months.map(([y, m]) => ({ date: `${ym(y, m)}-01`, price: Math.round(level.get(ym(y, m)) * 1e6) / 1e6 }));
}
const ym = (y, m) => `${y}-${String(m).padStart(2, '0')}`;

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
