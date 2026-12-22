import { useEffect, useMemo, useState } from 'react';
import { authHeader } from '../utils/auth.js';
import { lsSet } from '../utils/safeStorage.js';
import { localDate } from '../utils/localDate.js';

const CACHE_TTL_MS  = 6 * 60 * 60 * 1000;  // 6 h

// Gdy Finnhub nie odpowie. 2027 z oficjalnych kalendarzy (22.12.2026): BLS, Fed (po zmianie
// z 12.11.2026: bez grudnia, październik bez decyzji), EBC i NBP (sierpień bez decyzji).
// Terminy na 2028 dopisać pod koniec 2027 — zob. BACKLOG.md.
export const MACRO_FALLBACK = [
  { date: '2026-05-13', title: 'US CPI (kwiecień)',      currency: 'USD', impact: 'High',   type: 'MACRO' },
  { date: '2026-05-14', title: 'US PPI MoM',             currency: 'USD', impact: 'Medium', type: 'MACRO' },
  { date: '2026-05-14', title: 'US Retail Sales MoM',    currency: 'USD', impact: 'Medium', type: 'MACRO' },
  { date: '2026-05-20', title: 'FOMC Minutes',           currency: 'USD', impact: 'High',   type: 'MACRO' },
  { date: '2026-05-23', title: 'PMI Manufacturing (EU)', currency: 'EUR', impact: 'Medium', type: 'MACRO' },
  { date: '2026-05-28', title: 'US GDP Growth Rate',     currency: 'USD', impact: 'High',   type: 'MACRO' },
  { date: '2026-05-30', title: 'Core PCE Price Index',   currency: 'USD', impact: 'High',   type: 'MACRO' },
  { date: '2026-06-04', title: 'EBC – posiedzenie',      currency: 'EUR', impact: 'High',   type: 'MACRO' },
  { date: '2026-06-11', title: 'US CPI (maj)',            currency: 'USD', impact: 'High',   type: 'MACRO' },
  { date: '2026-06-17', title: 'Fed FOMC',               currency: 'USD', impact: 'High',   type: 'MACRO' },
  { date: '2026-07-14', title: 'US CPI (czerwiec)',      currency: 'USD', impact: 'High',   type: 'MACRO' },
  { date: '2026-07-23', title: 'EBC – posiedzenie',      currency: 'EUR', impact: 'High',   type: 'MACRO' },
  { date: '2026-07-29', title: 'Fed FOMC',               currency: 'USD', impact: 'High',   type: 'MACRO' },
  { date: '2026-08-12', title: 'US CPI (lipiec)',        currency: 'USD', impact: 'High',   type: 'MACRO' },
  { date: '2026-09-10', title: 'EBC – posiedzenie',      currency: 'EUR', impact: 'High',   type: 'MACRO' },
  { date: '2026-09-10', title: 'US CPI (sierpień)',      currency: 'USD', impact: 'High',   type: 'MACRO' },
  { date: '2026-09-16', title: 'Fed FOMC',               currency: 'USD', impact: 'High',   type: 'MACRO' },
  { date: '2026-10-14', title: 'US CPI (wrzesień)',     currency: 'USD', impact: 'High',   type: 'MACRO' },
  { date: '2026-10-22', title: 'EBC – posiedzenie',      currency: 'EUR', impact: 'High',   type: 'MACRO' },
  { date: '2026-10-28', title: 'Fed FOMC',               currency: 'USD', impact: 'High',   type: 'MACRO' },
  { date: '2026-11-12', title: 'US CPI (październik)',   currency: 'USD', impact: 'High',   type: 'MACRO' },
  { date: '2026-12-10', title: 'EBC – posiedzenie',      currency: 'EUR', impact: 'High',   type: 'MACRO' },
  { date: '2026-12-10', title: 'US CPI (listopad)',      currency: 'USD', impact: 'High',   type: 'MACRO' },
  { date: '2026-12-16', title: 'Fed FOMC',               currency: 'USD', impact: 'High',   type: 'MACRO' },
  { date: '2027-01-13', title: 'RPP – decyzja o stopach', currency: 'PLN', impact: 'High', type: 'MACRO' },
  { date: '2027-01-13', title: 'US CPI (grudzień)', currency: 'USD', impact: 'High', type: 'MACRO' },
  { date: '2027-01-27', title: 'Fed FOMC', currency: 'USD', impact: 'High', type: 'MACRO' },
  { date: '2027-02-03', title: 'RPP – decyzja o stopach', currency: 'PLN', impact: 'High', type: 'MACRO' },
  { date: '2027-02-04', title: 'EBC – posiedzenie', currency: 'EUR', impact: 'High', type: 'MACRO' },
  { date: '2027-02-11', title: 'US CPI (styczeń)', currency: 'USD', impact: 'High', type: 'MACRO' },
  { date: '2027-03-03', title: 'RPP – decyzja o stopach', currency: 'PLN', impact: 'High', type: 'MACRO' },
  { date: '2027-03-10', title: 'US CPI (luty)', currency: 'USD', impact: 'High', type: 'MACRO' },
  { date: '2027-03-17', title: 'Fed FOMC', currency: 'USD', impact: 'High', type: 'MACRO' },
  { date: '2027-03-18', title: 'EBC – posiedzenie', currency: 'EUR', impact: 'High', type: 'MACRO' },
  { date: '2027-04-07', title: 'RPP – decyzja o stopach', currency: 'PLN', impact: 'High', type: 'MACRO' },
  { date: '2027-04-13', title: 'US CPI (marzec)', currency: 'USD', impact: 'High', type: 'MACRO' },
  { date: '2027-04-28', title: 'Fed FOMC', currency: 'USD', impact: 'High', type: 'MACRO' },
  { date: '2027-04-29', title: 'EBC – posiedzenie', currency: 'EUR', impact: 'High', type: 'MACRO' },
  { date: '2027-05-06', title: 'RPP – decyzja o stopach', currency: 'PLN', impact: 'High', type: 'MACRO' },
  { date: '2027-05-12', title: 'US CPI (kwiecień)', currency: 'USD', impact: 'High', type: 'MACRO' },
  { date: '2027-06-02', title: 'RPP – decyzja o stopach', currency: 'PLN', impact: 'High', type: 'MACRO' },
  { date: '2027-06-09', title: 'Fed FOMC', currency: 'USD', impact: 'High', type: 'MACRO' },
  { date: '2027-06-10', title: 'EBC – posiedzenie', currency: 'EUR', impact: 'High', type: 'MACRO' },
  { date: '2027-06-10', title: 'US CPI (maj)', currency: 'USD', impact: 'High', type: 'MACRO' },
  { date: '2027-07-07', title: 'RPP – decyzja o stopach', currency: 'PLN', impact: 'High', type: 'MACRO' },
  { date: '2027-07-14', title: 'US CPI (czerwiec)', currency: 'USD', impact: 'High', type: 'MACRO' },
  { date: '2027-07-22', title: 'EBC – posiedzenie', currency: 'EUR', impact: 'High', type: 'MACRO' },
  { date: '2027-07-28', title: 'Fed FOMC', currency: 'USD', impact: 'High', type: 'MACRO' },
  { date: '2027-08-11', title: 'US CPI (lipiec)', currency: 'USD', impact: 'High', type: 'MACRO' },
  { date: '2027-09-08', title: 'RPP – decyzja o stopach', currency: 'PLN', impact: 'High', type: 'MACRO' },
  { date: '2027-09-09', title: 'EBC – posiedzenie', currency: 'EUR', impact: 'High', type: 'MACRO' },
  { date: '2027-09-14', title: 'US CPI (sierpień)', currency: 'USD', impact: 'High', type: 'MACRO' },
  { date: '2027-09-15', title: 'Fed FOMC', currency: 'USD', impact: 'High', type: 'MACRO' },
  { date: '2027-10-06', title: 'RPP – decyzja o stopach', currency: 'PLN', impact: 'High', type: 'MACRO' },
  { date: '2027-10-14', title: 'US CPI (wrzesień)', currency: 'USD', impact: 'High', type: 'MACRO' },
  { date: '2027-10-28', title: 'EBC – posiedzenie', currency: 'EUR', impact: 'High', type: 'MACRO' },
  { date: '2027-11-04', title: 'RPP – decyzja o stopach', currency: 'PLN', impact: 'High', type: 'MACRO' },
  { date: '2027-11-10', title: 'US CPI (październik)', currency: 'USD', impact: 'High', type: 'MACRO' },
  { date: '2027-11-17', title: 'Fed FOMC', currency: 'USD', impact: 'High', type: 'MACRO' },
  { date: '2027-12-08', title: 'RPP – decyzja o stopach', currency: 'PLN', impact: 'High', type: 'MACRO' },
  { date: '2027-12-10', title: 'US CPI (listopad)', currency: 'USD', impact: 'High', type: 'MACRO' },
  { date: '2027-12-16', title: 'EBC – posiedzenie', currency: 'EUR', impact: 'High', type: 'MACRO' },
];

const COUNTRY_TO_CUR = { US: 'USD', EU: 'EUR', GB: 'GBP', PL: 'PLN', CA: 'CAD', JP: 'JPY', CN: 'CNY' };

function fromCache(key, ttl) {
  try {
    const item = JSON.parse(localStorage.getItem(key));
    if (item && Date.now() - item.ts < ttl) return item.data;
  } catch {}
  return null;
}

function toCache(key, data) {
  try { lsSet(key, JSON.stringify({ ts: Date.now(), data })); } catch {}
}

function isoDate(str) {
  if (!str) return null;
  if (/^\d{4}-\d{2}-\d{2}/.test(str)) return str.slice(0, 10);
  return null;
}

function capImpact(s) {
  if (!s) return 'Low';
  const l = s.toLowerCase();
  if (l === 'high')   return 'High';
  if (l === 'medium') return 'Medium';
  return 'Low';
}

// ── Finnhub: ekonomiczny calendar ────────────────────────────────────────────
async function fetchMacroEvents() {
  const cacheKey = 'cal_macro_fh';
  const cached = fromCache(cacheKey, CACHE_TTL_MS);
  if (cached) return cached;

  const from = localDate();
  const to   = new Date(Date.now() + 180 * 86400000).toISOString().slice(0, 10);

  try {
    const res = await fetch(
      `/api/finnhub/v1/calendar/economic?from=${from}&to=${to}`,
      { signal: AbortSignal.timeout(10000), headers: authHeader() }
    );
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const events = (data.economicCalendar || [])
      .filter(e => {
        const imp = e.impact?.toLowerCase();
        const cur = COUNTRY_TO_CUR[e.country];
        return (imp === 'high' || imp === 'medium') && cur;
      })
      .map(e => ({
        date:     isoDate(e.time),
        type:     'MACRO',
        title:    e.event,
        currency: COUNTRY_TO_CUR[e.country] ?? e.country,
        impact:   capImpact(e.impact),
        time:     e.time?.slice(11, 16) || null,
        forecast: e.estimate != null ? String(e.estimate) : null,
        previous: e.prev     != null ? String(e.prev)     : null,
        actual:   e.actual   != null ? String(e.actual)   : null,
      }))
      .filter(e => e.date);

    toCache(cacheKey, events);
    return events;
  } catch (err) {
    console.warn('[cal] Finnhub economic:', err.message);
    // fallback do hardcoded listy
    return MACRO_FALLBACK;
  }
}

// ── Daty wyników spółek z portfela (GPW i USA) ───────────────────────────────
// noDate — spółki bez podanej daty, noSource — giełdy, dla których nie mamy
// źródła terminów, failed — źródło nie odpowiedziało.
const NO_EARNINGS = { events: [], noDate: [], noSource: [], failed: [] };
async function fetchEarnings(symbols) {
  if (!symbols.length) return NO_EARNINGS;
  const cacheKey = `cal_earn_v3_${[...symbols].sort().join(',')}`;
  const cached = fromCache(cacheKey, CACHE_TTL_MS);
  if (cached) return cached;
  try {
    const res = await fetch(`/api/calendar/earnings?symbols=${encodeURIComponent(symbols.join(','))}`, { signal: AbortSignal.timeout(45000), headers: authHeader() });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const out = { events: data.events.map(e => ({ ...e, type: 'EARN' })), noDate: data.noDate, noSource: data.noSource ?? [], failed: data.failed };
    if (!out.failed.length) toCache(cacheKey, out);
    return out;
  } catch (err) {
    console.warn('[cal] earnings:', err.message);
    return { ...NO_EARNINGS, failed: symbols };
  }
}

// ── Główny hook ───────────────────────────────────────────────────────────────
export default function useCalendarData(symbols) {
  const [macro, setMacro] = useState([]);
  const [earnings, setEarnings] = useState(NO_EARNINGS);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetchMacroEvents().then(list => { if (!cancelled) setMacro(list); });
    return () => { cancelled = true; };
  }, []);

  const symbolKey = symbols.join(',');
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetchEarnings(symbolKey ? symbolKey.split(',') : []).then(r => {
      if (!cancelled) { setEarnings(r); setLoading(false); }
    });
    return () => { cancelled = true; };
  }, [symbolKey]);

  const events = useMemo(() => [...macro, ...earnings.events], [macro, earnings]);
  return { events, loading, noDate: earnings.noDate, noSource: earnings.noSource, failed: earnings.failed };
}
