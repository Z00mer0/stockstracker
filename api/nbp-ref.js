import { rateLimited } from './_rateLimit.js';
// Historia stopy referencyjnej NBP: [{ date: 'RRRR-MM-DD', rate: 3.75 }] rosnąco.
// Od niej zależy oprocentowanie obligacji ROR i DOR.
const URL_NBP = 'https://static.nbp.pl/dane/stopy/stopy_procentowe_archiwum.xml';

export function parseNbpRates(xml) {
  const out = [];
  for (const block of xml.split(/(?=obowiazuje_od=")/).slice(1)) {
    const date = /^obowiazuje_od="(\d{4}-\d{2}-\d{2})"/.exec(block)?.[1];
    const tag = /<pozycja\b[^>]*\bid="ref"[^>]*>/.exec(block)?.[0];
    const rate = parseFloat(/oprocentowanie="([\d.,]+)"/.exec(tag ?? '')?.[1]?.replace(',', '.'));
    if (date && rate >= 0) out.push({ date, rate });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (req.method === 'OPTIONS') { res.status(200).end(); return; }
  if (rateLimited(req, res)) return;
  try {
    const r = await fetch(URL_NBP, { signal: AbortSignal.timeout(10000) });
    if (!r.ok) throw new Error(`NBP HTTP ${r.status}`);
    const rates = parseNbpRates(await r.text());
    if (!rates.length) throw new Error('Empty NBP response');
    res.setHeader('Cache-Control', 's-maxage=43200, stale-while-revalidate=172800');
    return res.status(200).json(rates);
  } catch (e) {
    console.error('nbp-ref error:', e.message);
    return res.status(502).json({ error: 'nbp_unavailable' });
  }
}
