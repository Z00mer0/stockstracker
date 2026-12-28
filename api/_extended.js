import { yahooSymbol } from './_crypto.js';
// Kursy z USA sprzed otwarcia i po zamknięciu sesji (/api/quotes?format=extended).
// Osobno od zwykłych kursów: zapytanie z handlem poza sesją zmienia
// w odpowiedzi Yahoo „poprzednie zamknięcie”, czyli zmianę dnia.
// Osobny plik, nie osobny adres: na Vercelu liczba funkcji jest ograniczona.

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

// Ostatni kurs spoza sesji względem ostatniego zamknięcia albo null, gdy trwa
// sesja, handlu poza nią nie było albo giełda jest spoza Nowego Jorku.
export function parseExtended(result, nowSec = Date.now() / 1000) {
  const meta = result?.meta;
  const p = meta?.currentTradingPeriod;
  const base = meta?.regularMarketPrice;
  if (!(base > 0) || !p?.pre || !p?.regular || !p?.post || meta.exchangeTimezoneName !== 'America/New_York') return null;
  const session = nowSec < p.regular.start ? 'pre' : nowSec >= p.regular.end ? 'post' : null;
  if (!session) return null;
  const { start, end } = p[session];
  const ts = result.timestamp ?? [];
  const closes = result.indicators?.quote?.[0]?.close ?? [];
  for (let i = ts.length - 1; i >= 0 && ts[i] >= start; i--) {
    if (ts[i] <= end && closes[i] > 0) {
      return { session, price: closes[i], changePct: (closes[i] / base - 1) * 100, time: ts[i] };
    }
  }
  return null;
}

// { extended } — także null, gdy handlu poza sesją brak; null — błąd przejściowy.
export async function fetchExtended(sym) {
  try {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSymbol(sym))}?interval=5m&range=1d&includePrePost=true`;
    const r = await fetch(url, { headers: { 'User-Agent': UA, 'Accept': 'application/json' }, signal: AbortSignal.timeout(8000) });
    if (r.status === 404) return { extended: null };
    if (!r.ok) return null;
    const result = (await r.json())?.chart?.result?.[0];
    return result ? { extended: parseExtended(result) } : null;
  } catch { return null; }
}
