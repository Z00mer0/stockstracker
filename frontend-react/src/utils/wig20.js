// WIG20 z dywidendami (WIG20TR) — do porównań z portfelem, który dywidendy liczy. Z /api/bench-pl: [{ date, price }] rosnąco, [] gdy brak odpowiedzi.
export async function wig20Series() {
  try {
    const r = await fetch('/api/bench-pl?s=WIG20TR', { signal: AbortSignal.timeout(15000) });
    const pts = await r.json();
    return Array.isArray(pts) ? pts : [];
  } catch { return []; }
}

// Kurs WIG20 z dnia (ostatnia sesja nie później).
// Wspólne dla raportów okresowych i podsumowania roku.
export async function wig20On(date) {
  return (await wig20Series()).findLast(p => p.date <= date)?.price ?? null;
}
