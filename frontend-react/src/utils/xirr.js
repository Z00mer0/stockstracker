// ── XIRR ────────────────────────────────────────────────────────────────────
// cashFlows: [{ date: 'YYYY-MM-DD', amount: number }]
// Returns annualised rate as percentage (e.g. 12.0 = 12%), or null if can't converge
export function calcXIRR(cashFlows) {
  if (!cashFlows || cashFlows.length < 2) return null;
  const sorted = [...cashFlows].sort((a, b) => a.date.localeCompare(b.date));
  const t0 = new Date(sorted[0].date).getTime();

  function npv(r) {
    return sorted.reduce((sum, cf) => {
      const t = (new Date(cf.date).getTime() - t0) / (365.25 * 86400 * 1000);
      return sum + cf.amount / Math.pow(1 + r, t);
    }, 0);
  }

  let r = 0.1;
  for (let i = 0; i < 300; i++) {
    const f = npv(r);
    const df = (npv(r + 0.0001) - f) / 0.0001;
    if (Math.abs(df) < 1e-10) break;
    const next = r - f / df;
    if (Math.abs(next - r) < 1e-8) { r = next; break; }
    r = Math.max(-0.99, next);
  }
  // Samo zakończenie pętli nic nie znaczy: przy płaskim NPV (np. pozycja
  // wyzerowana, bo ceny się nie załadowały) pochodna jest zerowa, pętla
  // przerywa się w pierwszym kroku i na zewnątrz wyciekało `r` = 0.1, czyli
  // "+10%" na inwestycji wartej zero. Wynik uznajemy tylko wtedy, gdy NPV
  // faktycznie wyszło na zero — w skali samych przepływów, bo bezwzględny
  // próg znaczyłby co innego dla portfela za 1 tys. i za 1 mln.
  const scale = sorted.reduce((s, cf) => s + Math.abs(cf.amount), 0);
  if (isFinite(r) && r > -0.99 && !(scale > 0 && Math.abs(npv(r)) > 1e-4 * scale)) return r * 100;
  return bisect(npv);
}

// Przy dużej stracie Newton wypada poza zakres. Wtedy szukamy zmiany znaku NPV po stronie strat
// (od 0% w dół do −99,9%), najbliżej zera, i dzielimy przedział na pół.
function bisect(npv) {
  const STEP = 0.02;
  let hi = 0, atHi = npv(0);
  for (let lo = -STEP; lo > -1; lo -= STEP) {
    const atLo = npv(Math.max(lo, -0.999));
    if (atLo * atHi < 0) {
      let a = Math.max(lo, -0.999), b = hi, fa = atLo;
      for (let i = 0; i < 60; i++) {
        const m = (a + b) / 2, fm = npv(m);
        if (fa * fm <= 0) b = m; else { a = m; fa = fm; }
      }
      return (a + b) / 2 * 100;
    }
    hi = lo; atHi = atLo;
  }
  return null;
}
