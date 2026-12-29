// Kursy, których nie ma Yahoo: fundusze TFI i kontrakty terminowe z GPW (tabele
// Bankiera) oraz drugi kurs spółek i ETF-ów z GPW (BiznesRadar) — do kontroli kursu
// z Yahoo i jako zapas. Do grudnia 2026 było to stooq.com, ale przestało
// udostępniać kursy programom.
//
// Każda tabela to jedna strona z całym rynkiem, więc pobieramy ją raz na
// kilka minut (fundusze raz na 6 godzin — wycena jest dzienna) i odpowiadamy z pamięci.

const UA = 'Zyskomierz/1.0 (+https://myfund-app.vercel.app)';
const MIN = 60_000;
const TABLES = {
  shares:  { url: 'https://www.biznesradar.pl/gielda/akcje_gpw', ttl: 5 * MIN, parse: parseShares },
  etfs:    { url: 'https://www.biznesradar.pl/gielda/etf', ttl: 5 * MIN, parse: parseShares },
  futures: { url: 'https://www.bankier.pl/gielda/notowania/futures', ttl: 5 * MIN, parse: parseFutures },
  funds:   { url: 'https://www.bankier.pl/fundusze/notowania/wszystkie', ttl: 360 * MIN, parse: parseFunds },
};

// Fundusz: kod z Bankiera z „.TFI”, np. PCS61.TFI. Stare kody ze stooq (1048.N)
// rozpoznajemy, ale nie mają już kursu.
export const isFundSymbol = sym => /^(\d+\.N|[A-Z0-9]{3,10}\.TFI)$/i.test(String(sym ?? ''));
// „STOOQ:FW20H2720” — kontrakt terminowy (przedrostek został w zapisanych danych).
export const isFuture = sym => /^STOOQ:[A-Z0-9._-]{1,20}$/i.test(String(sym ?? ''));

const text = html => html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;|\u00a0/g, ' ').replace(/&quot;|&#34;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const number = s => { const n = parseFloat(String(s ?? '').replace(/\s/g, '').replace(',', '.')); return n > 0 ? n : null; };
const rowsOf = html => html.split(/<tr[\s>]/).slice(1);
const cellsOf = row => [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map(m => text(m[1]));

const warsaw = (now, opts) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Warsaw', ...opts }).format(now);
const MONTHS = ['sty', 'lut', 'mar', 'kwi', 'maj', 'cze', 'lip', 'sie', 'wrz', 'paź', 'lis', 'gru'];

// „16:09” — dziś; „4 maj 15:00” — ostatnia transakcja sprzed dni albo miesięcy.
export function tradeTime(s, now = new Date()) {
  const today = warsaw(now), m = String(s ?? '').match(/^(?:(\d{1,2}) (\S{3})\S* )?(?:(\d{4}) )?(\d{1,2}:\d{2})$/);
  if (!m) return null;
  if (!m[1]) return { date: today, time: m[4] };
  const month = MONTHS.indexOf(m[2].toLowerCase()) + 1;
  if (!month) return null;
  const at = y => `${y}-${String(month).padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  const year = Number(today.slice(0, 4));
  return { date: m[3] ? at(m[3]) : at(year) > today ? at(year - 1) : at(year), time: m[4] };
}

export function parseShares(html, now = new Date()) {
  const out = new Map();
  for (const row of rowsOf(html)) {
    const ticker = row.match(/<a href="\/notowania\/[^"]+"[^>]*>\s*([A-Z0-9]{2,16})(?:\s|\(|<)/)?.[1];
    const pick = type => text(row.match(new RegExp(`data-push-type="${type}"[^>]*>([\\s\\S]*?)</span>`))?.[1] ?? '');
    const price = number(pick('QuoteClose')), at = tradeTime(pick('time'), now);
    if (ticker && price && at) out.set(`${ticker}.WA`, { source: 'BiznesRadar', price, ...at });
  }
  return out;
}

export function parseFutures(html) {
  const out = new Map();
  for (const row of rowsOf(html)) {
    const code = row.match(/symbol=(F[A-Z0-9]+)"/)?.[1];
    const cells = cellsOf(row), price = number(cells[1]);
    const at = cells.map(c => c.match(/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})$/)).find(Boolean);
    if (code && price && at) out.set(code, { source: 'Bankier.pl', price, date: at[1], time: at[2] });
  }
  return out;
}

export function parseFunds(html) {
  const out = new Map();
  for (const row of rowsOf(html)) {
    const m = row.match(/<a href="\/fundusze\/notowania\/([A-Z0-9]+)"[^>]*>([\s\S]*?)<\/a>/);
    const cells = cellsOf(row), price = number(cells[1]);
    const date = cells.findLast(c => /^\d{4}-\d{2}-\d{2}$/.test(c));
    if (m && price && date) out.set(`${m[1]}.TFI`, { source: 'Bankier.pl', price, date, time: null, name: text(m[2]), currency: /^[A-Z]{3}$/.test(cells[2] ?? '') ? cells[2] : 'PLN' });
  }
  return out;
}

const cache = {};   // tabela → { at, promise, last }

export async function table(name, { fetchImpl = fetch, now = Date.now() } = {}) {
  const { url, ttl, parse } = TABLES[name], c = (cache[name] ??= { at: 0, promise: null, last: new Map() });
  if (c.promise && now - c.at < ttl) return c.promise;
  c.at = now;
  c.promise = (async () => {
    try {
      const r = await fetchImpl(url, { headers: { 'User-Agent': UA, Accept: 'text/html' }, signal: AbortSignal.timeout(8000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const rows = parse(await r.text());
      if (!rows.size) throw new Error('pusta tabela');
      c.last = rows;
    } catch (e) {
      console.error(`[gpwQuotes] ${name}:`, e.message);
      c.at = now - ttl + MIN;          // ponowna próba za minutę, do tego czasu ostatnie znane
    }
    return c.last;
  })();
  return c.promise;
}

/** { source, price, date, time } albo null — brak kursu albo źródło nie odpowiada. */
export async function gpwQuote(sym, opts) {
  const s = String(sym ?? '').toUpperCase();
  const name = isFundSymbol(s) ? 'funds' : isFuture(s) ? 'futures' : /^ETF\w+\.WA$/.test(s) ? 'etfs' : s.endsWith('.WA') ? 'shares' : null;
  if (!name || /^\d+\.N$/.test(s)) return null;
  return (await table(name, opts)).get(isFuture(s) ? s.slice(6) : s) ?? null;
}

/** Fundusze po nazwie albo kodzie: [{ symbol, name, price, currency, date }] */
export async function searchFunds(q, opts) {
  const words = String(q ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return [...await table('funds', opts)]
    .filter(([symbol, f]) => { const hay = `${symbol} ${f.name}`.toLowerCase(); return words.every(w => hay.includes(w)); })
    .slice(0, 12)
    .map(([symbol, f]) => ({ symbol, name: f.name, price: f.price, currency: f.currency, date: f.date }));
}

export function _clearTables() { for (const k of Object.keys(cache)) delete cache[k]; }
