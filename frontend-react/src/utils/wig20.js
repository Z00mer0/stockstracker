// WIG20 z dywidendami (WIG20TR) — do porównań z portfelem, który dywidendy liczy. Z /api/bench-pl: [{ date, price }] rosnąco, [] gdy brak odpowiedzi.
export async function wig20Series() {
  try {
    const r = await fetch('/api/bench-pl?s=WIG20TR', { signal: AbortSignal.timeout(15000) });
    const pts = await r.json();
    return Array.isArray(pts) ? pts : [];
  } catch { return []; }
}
