// Raporty ESPI/EBI spółek (/api/reports).
import { authHeader } from '../utils/auth.js';

export const SENTIMENT_TONE = { positive: 'up', negative: 'down', neutral: 'neutral' };
export const gpwSymbols = list => [...new Set(list.map(x => x.symbol).filter(s => s?.endsWith('.WA')))];

export async function loadReports(path) {
  const r = await fetch(`${import.meta.env.VITE_API_URL ?? ''}/api/reports${path}`, { headers: authHeader(), signal: AbortSignal.timeout(90000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

// Raport okresowy nie ma tytułu; przed wczytaniem strony wiadomo tylko, że jest bez numeru kolejnego.
export function reportTitle(item, t) {
  return item.title || t(item.period ? `rep_${item.period}` : item.number.includes('/') ? 'rep_untitled' : 'rep_periodic');
}
