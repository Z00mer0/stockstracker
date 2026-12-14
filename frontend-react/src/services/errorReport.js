// Błędy aplikacji z urządzeń użytkowników → log serwera (/api/client-error).
// Wcześniej awaria na telefonie była niewidoczna, dopóki ktoś nie przysłał
// zrzutu ekranu. Bez zewnętrznych usług; najwyżej 5 zgłoszeń na wizytę,
// powtórki tego samego błędu pomijane.
const sent = new Set();
let count = 0;

export function reportError(error, extra = {}) {
  try {
    const message = String(error?.message || error || 'unknown').slice(0, 300);
    const key = message + (extra.where || '');
    if (count >= 5 || sent.has(key)) return;
    sent.add(key);
    count++;
    const body = JSON.stringify({
      message,
      stack: String(error?.stack || '').slice(0, 1500),
      where: String(extra.where || '').slice(0, 80),
      url: location.pathname,
      ua: navigator.userAgent.slice(0, 200),
    });
    // keepalive: zgłoszenie dochodzi także przy zamykaniu strony.
    fetch('/api/client-error', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true }).catch(() => {});
  } catch { /* zgłaszanie nie może samo wywołać błędu */ }
}

export function installErrorReporting() {
  window.addEventListener('error', e => {
    // Błędy ładowania zasobów (obrazki logo, blokady sieci) to nie awarie aplikacji.
    if (e.error) reportError(e.error, { where: 'window' });
  });
  window.addEventListener('unhandledrejection', e => {
    const r = e.reason;
    // Przerwane i nieudane zapytania sieciowe obsługuje apiClient — nie zgłaszamy.
    if (r?.name === 'AbortError' || r?.name === 'TimeoutError' || /Failed to fetch|NetworkError|Load failed/i.test(String(r?.message || r))) return;
    reportError(r, { where: 'promise' });
  });
}
