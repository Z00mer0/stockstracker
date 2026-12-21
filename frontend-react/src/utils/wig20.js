// Kurs WIG20 z dnia (ostatnia sesja nie później) — z /api/bench-pl.
// Wspólne dla raportów okresowych i podsumowania roku.
export async function wig20On(date) {
  try {
    const r = await fetch('/api/bench-pl?s=WIG20', { signal: AbortSignal.timeout(15000) });
    const pts = await r.json();
    const hit = Array.isArray(pts) ? [...pts].reverse().find(p => p.date <= date) : null;
    return hit?.price ?? null;
  } catch { return null; }
}
